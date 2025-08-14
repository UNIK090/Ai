import { Command } from "commander";
import chalk from "chalk";
import { spawn } from "cross-spawn";
import fs from "fs/promises";
import { existsSync } from "fs";
import path from "path";

interface TemplateConfig {
  name: string;
  registryItems: string[];
  additionalFiles: Array<{
    source: string;
    target: string;
  }>;
}

interface ProviderConfig {
  name: string;
  displayName: string;
  description: string;
  dependencies: Record<string, string>;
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

// Load template configuration
async function loadTemplate(name: string): Promise<TemplateConfig> {
  const templatePath = path.join(
    path.dirname(new URL(import.meta.url).pathname),
    "..",
    "..",
    "templates",
    name,
    "template.json",
  );
  const content = await fs.readFile(templatePath, "utf-8");
  return JSON.parse(content);
}

// Load provider configuration
async function loadProvider(name: string): Promise<ProviderConfig> {
  const providerPath = path.join(
    path.dirname(new URL(import.meta.url).pathname),
    "..",
    "..",
    "templates",
    "providers",
    name,
    "provider.json",
  );
  const content = await fs.readFile(providerPath, "utf-8");
  return JSON.parse(content);
}

// Copy template files to project
async function copyTemplateFiles(
  templateConfig: TemplateConfig,
  templateBasePath: string,
  targetPath: string,
): Promise<void> {
  for (const file of templateConfig.additionalFiles) {
    const sourcePath = path.join(templateBasePath, file.source);
    const destPath = path.join(targetPath, file.target);

    // Create directory if it doesn't exist
    await fs.mkdir(path.dirname(destPath), { recursive: true });

    // Copy file
    await fs.copyFile(sourcePath, destPath);
  }
}

// Copy provider files to project
async function copyProviderFiles(
  providerName: string,
  targetPath: string,
): Promise<void> {
  const providerPath = path.join(
    path.dirname(new URL(import.meta.url).pathname),
    "..",
    "..",
    "templates",
    "providers",
    providerName,
  );

  // Copy all files from provider directory except provider.json
  const copyDir = async (src: string, dest: string) => {
    await fs.mkdir(dest, { recursive: true });
    const entries = await fs.readdir(src, { withFileTypes: true });

    for (const entry of entries) {
      const srcPath = path.join(src, entry.name);
      const destPath = path.join(dest, entry.name);

      if (entry.name === "provider.json") continue;

      if (entry.isDirectory()) {
        await copyDir(srcPath, destPath);
      } else {
        await fs.copyFile(srcPath, destPath);
      }
    }
  };

  await copyDir(providerPath, targetPath);
}

// Merge provider dependencies into package.json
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

// Execute command and return promise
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

// Main project creation function
async function createProject(projectName: string, options: any): Promise<void> {
  // Handle absolute vs relative paths
  const projectPath = path.isAbsolute(projectName) 
    ? projectName 
    : path.join(process.cwd(), projectName);

  // Determine provider
  const provider = options.provider || mapTemplateToProvider(options.template);

  console.log(
    chalk.blue(`Creating assistant-ui project with ${provider} provider...`),
  );

  // Step 1: Create Next.js base
  console.log(chalk.gray("Creating Next.js application..."));
  const createNextArgs = ["create-next-app@latest", projectPath];

  // Add package manager flags
  if (options.useNpm) createNextArgs.push("--use-npm");
  if (options.usePnpm) createNextArgs.push("--use-pnpm");
  if (options.useYarn) createNextArgs.push("--use-yarn");
  if (options.useBun) createNextArgs.push("--use-bun");

  // Add other flags
  createNextArgs.push("--typescript");
  createNextArgs.push("--tailwind");
  createNextArgs.push("--app");
  createNextArgs.push("--no-src-dir");
  createNextArgs.push("--import-alias", "@/*");

  // Skip install initially as we'll install after adding dependencies
  createNextArgs.push("--skip-install");

  await execAsync("npx", createNextArgs);

  // Step 2: Load base template
  console.log(chalk.gray("Loading base template..."));
  const baseTemplate = await loadTemplate("base");
  const templateBasePath = path.join(
    path.dirname(new URL(import.meta.url).pathname),
    "..",
    "..",
    "templates",
    "base",
  );

  // Step 3: Copy base template files
  console.log(chalk.gray("Copying template files..."));
  await copyTemplateFiles(baseTemplate, templateBasePath, projectPath);

  // Step 4: Install registry items
  if (baseTemplate.registryItems.length > 0) {
    console.log(chalk.gray("Installing assistant-ui components..."));

    // Install all registry items in one command to avoid duplicates
    const registryUrls = baseTemplate.registryItems.map(
      item => `https://r.assistant-ui.com/${item}`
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
  await copyProviderFiles(provider, projectPath);

  // Step 6: Load and merge provider dependencies
  const providerConfig = await loadProvider(provider);
  await mergeDependencies(providerConfig.dependencies, projectPath);

  // Step 7: .env.example will be copied from provider if it exists
  // Not creating .env.local - users should do this manually with their actual keys

  // Step 8: Install dependencies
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

  // Success message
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
  
  // Check if .env.example exists
  const envExamplePath = path.join(projectPath, ".env.example");
  if (existsSync(envExamplePath)) {
    console.log(chalk.yellow("Don't forget to copy .env.example to .env.local and add your API keys"));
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
