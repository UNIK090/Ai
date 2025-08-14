import { Command } from "commander";
import chalk from "chalk";
import { spawn } from "cross-spawn";
import fs from "fs/promises";
import { existsSync } from "fs";
import path from "path";
import { fileURLToPath } from "url";

interface TemplatesConfig {
  base: {
    registryItems: string[];
    files: Array<{
      source: string;
      target: string;
    }>;
  };
  providers: Record<
    string,
    {
      displayName: string;
      description: string;
      path: string;
      dependencies: Record<string, string>;
    }
  >;
}

// Map legacy template names to providers for backward compatibility
function mapTemplateToProvider(template: string | undefined): string {
  const mapping: Record<string, string> = {
    default: "assistant-cloud",
    langgraph: "langgraph",
    mcp: "mcp",
    "": "assistant-cloud",
  };
  return mapping[template || ""] || "assistant-cloud";
}

async function loadTemplates(): Promise<TemplatesConfig> {
  const __dirname = path.dirname(fileURLToPath(import.meta.url));
  const templatesPath = path.join(
    __dirname,
    "..",
    "..",
    "templates",
    "templates.json",
  );
  const content = await fs.readFile(templatesPath, "utf-8");
  return JSON.parse(content);
}

async function copyBaseFiles(
  files: Array<{ source: string; target: string }>,
  templatesDir: string,
  targetPath: string,
): Promise<void> {
  for (const file of files) {
    const sourcePath = path.join(templatesDir, file.source);
    const destPath = path.join(targetPath, file.target);

    await fs.mkdir(path.dirname(destPath), { recursive: true });
    await fs.copyFile(sourcePath, destPath);
  }
}

async function copyProviderFiles(
  providerPath: string,
  templatesDir: string,
  targetPath: string,
): Promise<void> {
  const fullProviderPath = path.join(templatesDir, providerPath);

  const copyDir = async (src: string, dest: string) => {
    await fs.mkdir(dest, { recursive: true });
    const entries = await fs.readdir(src, { withFileTypes: true });

    for (const entry of entries) {
      const srcPath = path.join(src, entry.name);
      const destPath = path.join(dest, entry.name);

      if (entry.isDirectory()) {
        await copyDir(srcPath, destPath);
      } else {
        await fs.copyFile(srcPath, destPath);
      }
    }
  };

  await copyDir(fullProviderPath, targetPath);
}

async function mergeDependencies(
  dependencies: Record<string, string>,
  targetPath: string,
): Promise<void> {
  const packageJsonPath = path.join(targetPath, "package.json");
  const content = await fs.readFile(packageJsonPath, "utf-8");
  const packageJson = JSON.parse(content);

  packageJson.dependencies = {
    ...packageJson.dependencies,
    ...dependencies,
  };

  await fs.writeFile(
    packageJsonPath,
    JSON.stringify(packageJson, null, 2) + "\n",
  );
}

function execAsync(command: string, args: string[]): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, {
      stdio: "inherit",
      shell: true,
    });

    child.on("error", reject);
    child.on("close", (code) => {
      if (code !== 0) {
        reject(new Error(`Command failed with code ${code}`));
      } else {
        resolve();
      }
    });
  });
}

async function createProject(projectName: string, options: any): Promise<void> {
  // Handle absolute vs relative paths
  const projectPath = path.isAbsolute(projectName)
    ? projectName
    : path.join(process.cwd(), projectName);

  const provider = options.provider || mapTemplateToProvider(options.template);

  console.log(
    chalk.blue(`Creating assistant-ui project with ${provider} provider...`),
  );

  // Step 1: Create Next.js base
  console.log(chalk.gray("Creating Next.js application..."));
  const createNextArgs = ["create-next-app@latest", projectPath];

  if (options.useNpm) createNextArgs.push("--use-npm");
  if (options.usePnpm) createNextArgs.push("--use-pnpm");
  if (options.useYarn) createNextArgs.push("--use-yarn");
  if (options.useBun) createNextArgs.push("--use-bun");

  createNextArgs.push("--typescript");
  createNextArgs.push("--tailwind");
  createNextArgs.push("--app");
  createNextArgs.push("--no-src-dir");
  createNextArgs.push("--import-alias", "@/*");

  // Skip install initially as we'll install after adding dependencies
  createNextArgs.push("--skip-install");

  await execAsync("npx", createNextArgs);

  // Step 2: Load templates configuration
  console.log(chalk.gray("Loading templates..."));
  const templates = await loadTemplates();
  const __dirname = path.dirname(fileURLToPath(import.meta.url));
  const templatesDir = path.join(__dirname, "..", "..", "templates");

  if (!templates.providers[provider]) {
    throw new Error(`Unknown provider: ${provider}`);
  }

  // Step 3: Copy base template files
  console.log(chalk.gray("Copying template files..."));
  await copyBaseFiles(templates.base.files, templatesDir, projectPath);

  // Step 4: Install registry items
  if (templates.base.registryItems.length > 0) {
    console.log(chalk.gray("Installing assistant-ui components..."));

    // Install all registry items in one command to minimize duplicates
    const registryUrls = templates.base.registryItems.map(
      (item) => `https://r.assistant-ui.com/${item}`,
    );

    await execAsync("npx", [
      "shadcn@latest",
      "add",
      ...registryUrls,
      "--yes",
      "--overwrite",
      "--cwd",
      projectPath,
    ]);
  }

  // Step 5: Copy provider files
  console.log(chalk.gray(`Installing ${provider} provider...`));
  const providerConfig = templates.providers[provider];
  await copyProviderFiles(providerConfig.path, templatesDir, projectPath);

  // Step 6: Merge provider dependencies
  await mergeDependencies(providerConfig.dependencies, projectPath);

  // Step 7: Install dependencies
  if (!options.skipInstall) {
    console.log(chalk.gray("Installing dependencies..."));

    let installCommand = "npm";
    let installArgs = ["install"];

    if (options.usePnpm) {
      installCommand = "pnpm";
      installArgs.push("--dir", projectPath);
    } else if (options.useYarn) {
      installCommand = "yarn";
      installArgs.push("--cwd", projectPath);
    } else if (options.useBun) {
      installCommand = "bun";
      installArgs.push("--cwd", projectPath);
    } else {
      // npm uses --prefix
      installArgs.push("--prefix", projectPath);
    }

    await execAsync(installCommand, installArgs);
  }

  console.log("");
  console.log(
    chalk.green(`✓ Success! Created ${projectName} at ${projectPath}`),
  );
  console.log("");
  console.log("Inside that directory, you can run:");
  console.log("");
  console.log(chalk.cyan("  npm run dev"));
  console.log("    Starts the development server");
  console.log("");
  console.log(chalk.cyan("  npm run build"));
  console.log("    Builds the app for production");
  console.log("");
  console.log("Get started by editing:");
  console.log(chalk.cyan("  app/page.tsx"));
  console.log("");

  const envExamplePath = path.join(projectPath, ".env.example");
  if (existsSync(envExamplePath)) {
    console.log(
      chalk.yellow(
        "Don't forget to copy .env.example to .env.local and add your API keys",
      ),
    );
    console.log("");
  }
}

export const create = new Command()
  .name("create")
  .description("create a new project")
  .argument("[project-directory]")
  .usage(`${chalk.green("[project-directory]")} [options]`)
  .option(
    "-t, --template <template>",
    `

  The template to use for the project, e.g. default, langgraph, mcp
`,
  )
  .option(
    "--provider <provider>",
    `

  The AI provider to use: assistant-cloud, vercel-ai-sdk, langgraph, mcp
`,
  )
  .option(
    "--use-npm",
    `

  Explicitly tell the CLI to bootstrap the application using npm
`,
  )
  .option(
    "--use-pnpm",
    `

  Explicitly tell the CLI to bootstrap the application using pnpm
`,
  )
  .option(
    "--use-yarn",
    `

  Explicitly tell the CLI to bootstrap the application using Yarn
`,
  )
  .option(
    "--use-bun",
    `

  Explicitly tell the CLI to bootstrap the application using Bun
`,
  )
  .option(
    "--skip-install",
    `

  Explicitly tell the CLI to skip installing packages
`,
  )
  .action(async (projectDirectory, opts) => {
    try {
      const projectName = projectDirectory || "my-assistant-app";
      await createProject(projectName, opts);
    } catch (error) {
      console.error(chalk.red("Error creating project:"), error);
      process.exit(1);
    }
  });
