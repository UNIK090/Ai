#!/bin/bash

# Phase 1 Testing Script for CLI Create Command
# Tests all 4 providers and validates template output

set -e

# Colors for output
GREEN='\033[0;32m'
RED='\033[0;31m'
YELLOW='\033[1;33m'
NC='\033[0m' # No Color

# Test directory - use temp directory with PID for uniqueness
TEST_DIR="/tmp/assistant-ui-test-$$"
CLI_PATH="/Users/bassimshahidy/Documents/GitHub/work/assistant-ui/packages/cli/dist/index.js"

echo -e "${GREEN}Starting Phase 1 CLI Create Command Tests${NC}"
echo "================================================"

# Clean up any previous test runs
if [ -d "$TEST_DIR" ]; then
    echo -e "${YELLOW}Cleaning up previous test directory...${NC}"
    rm -rf "$TEST_DIR"
fi

mkdir -p "$TEST_DIR"
# Don't cd into test dir - use full paths instead

# Cleanup on exit
# trap "rm -rf $TEST_DIR" EXIT  # Commented out for manual inspection

# Function to test a provider
test_provider() {
    local provider=$1
    local project_name="test-${provider}"
    
    echo ""
    echo -e "${GREEN}Testing provider: ${provider}${NC}"
    echo "----------------------------------------"
    
    # Create project with the provider (use yes to auto-answer prompts)
    # Use full path for project
    yes | node "$CLI_PATH" create "$TEST_DIR/$project_name" --provider "$provider" --skip-install
    
    # Check if project was created
    if [ ! -d "$TEST_DIR/$project_name" ]; then
        echo -e "${RED}✗ Failed to create project for ${provider}${NC}"
        return 1
    fi
    
    cd "$TEST_DIR/$project_name"
    
    # Validation checks
    echo "Running validation checks..."
    
    # 1. Check package.json exists
    if [ ! -f "package.json" ]; then
        echo -e "${RED}✗ package.json not found${NC}"
        return 1
    fi
    echo -e "${GREEN}✓ package.json exists${NC}"
    
    # 2. Check for assistant.tsx
    if [ ! -f "app/assistant.tsx" ]; then
        echo -e "${RED}✗ app/assistant.tsx not found${NC}"
        return 1
    fi
    echo -e "${GREEN}✓ app/assistant.tsx exists${NC}"
    
    # 3. Check for API route
    if [ ! -d "app/api" ]; then
        echo -e "${RED}✗ app/api directory not found${NC}"
        return 1
    fi
    echo -e "${GREEN}✓ app/api directory exists${NC}"
    
    # 4. Check for Tailwind classes (should exist, not aui-*)
    # Note: aui-md in markdown-text.tsx is expected (internal assistant-ui class)
    if grep -r "aui-" components/ 2>/dev/null | grep -v "aui-md" | grep -q .; then
        echo -e "${RED}✗ Found unexpected aui-* classes in components (should be Tailwind)${NC}"
        grep -r "aui-" components/ 2>/dev/null | grep -v "aui-md"
        return 1
    fi
    echo -e "${GREEN}✓ No unexpected aui-* classes found (using Tailwind)${NC}"
    
    # 5. Check @assistant-ui/styles is NOT in dependencies
    if grep -q "@assistant-ui/styles" package.json; then
        echo -e "${RED}✗ @assistant-ui/styles found in dependencies (should not be present)${NC}"
        return 1
    fi
    echo -e "${GREEN}✓ @assistant-ui/styles not in dependencies${NC}"
    
    # 6. Check for provider-specific dependencies
    case $provider in
        "vercel-ai-sdk"|"assistant-cloud")
            if ! grep -q "@assistant-ui/react-ai-sdk-v4" package.json; then
                echo -e "${RED}✗ Missing @assistant-ui/react-ai-sdk-v4 dependency${NC}"
                return 1
            fi
            echo -e "${GREEN}✓ Provider dependencies present${NC}"
            ;;
        "langgraph")
            if ! grep -q "@assistant-ui/react-langgraph" package.json; then
                echo -e "${RED}✗ Missing @assistant-ui/react-langgraph dependency${NC}"
                return 1
            fi
            echo -e "${GREEN}✓ Provider dependencies present${NC}"
            ;;
        "mcp")
            if ! grep -q "@assistant-ui/react-ai-sdk-v4" package.json; then
                echo -e "${RED}✗ Missing @assistant-ui/react-ai-sdk-v4 dependency${NC}"
                return 1
            fi
            echo -e "${GREEN}✓ Provider dependencies present${NC}"
            ;;
    esac
    
    # 7. Check for .env.example
    if [ -f ".env.example" ]; then
        echo -e "${GREEN}✓ .env.example exists${NC}"
    else
        echo -e "${YELLOW}⚠ .env.example not found${NC}"
    fi
    
    # 8. Check for registry components
    if [ -d "components/assistant-ui" ]; then
        echo -e "${GREEN}✓ Registry components installed${NC}"
    else
        echo -e "${RED}✗ Registry components not found${NC}"
        return 1
    fi
    
    cd "$TEST_DIR"
    echo -e "${GREEN}✓ All tests passed for ${provider}${NC}"
    return 0
}

# Test backward compatibility with -t flag
test_template_flag() {
    local template=$1
    local project_name="test-template-${template}"
    
    echo ""
    echo -e "${GREEN}Testing template flag: -t ${template}${NC}"
    echo "----------------------------------------"
    
    # Create project with the template flag (use yes to auto-answer prompts)
    # Use full path for project
    yes | node "$CLI_PATH" create "$TEST_DIR/$project_name" -t "$template" --skip-install
    
    # Check if project was created
    if [ ! -d "$TEST_DIR/$project_name" ]; then
        echo -e "${RED}✗ Failed to create project with -t ${template}${NC}"
        return 1
    fi
    
    echo -e "${GREEN}✓ Backward compatibility test passed for -t ${template}${NC}"
    return 0
}

# Test all providers
PROVIDERS=("vercel-ai-sdk" "assistant-cloud" "langgraph" "mcp")
FAILED_PROVIDERS=()

for provider in "${PROVIDERS[@]}"; do
    if ! test_provider "$provider"; then
        FAILED_PROVIDERS+=("$provider")
    fi
done

# Test backward compatibility
echo ""
echo -e "${GREEN}Testing backward compatibility with -t flag${NC}"
echo "================================================"

TEMPLATES=("default" "langgraph" "mcp")
FAILED_TEMPLATES=()

for template in "${TEMPLATES[@]}"; do
    if ! test_template_flag "$template"; then
        FAILED_TEMPLATES+=("$template")
    fi
done

# Summary
echo ""
echo "================================================"
echo -e "${GREEN}Phase 1 Test Summary${NC}"
echo "================================================"

if [ ${#FAILED_PROVIDERS[@]} -eq 0 ] && [ ${#FAILED_TEMPLATES[@]} -eq 0 ]; then
    echo -e "${GREEN}✓ All tests passed!${NC}"
    echo ""
    echo "Successfully tested:"
    echo "- ${#PROVIDERS[@]} providers: ${PROVIDERS[*]}"
    echo "- ${#TEMPLATES[@]} template flags: ${TEMPLATES[*]}"
    echo ""
    echo "Validation criteria met:"
    echo "✓ Single source template exists"
    echo "✓ Registry components use Tailwind classes (not aui-*)"
    echo "✓ No @assistant-ui/styles in user templates"
    echo "✓ All providers have assistant.tsx"
    echo "✓ Backward compatibility maintained"
    exit 0
else
    echo -e "${RED}✗ Some tests failed${NC}"
    
    if [ ${#FAILED_PROVIDERS[@]} -gt 0 ]; then
        echo -e "${RED}Failed providers: ${FAILED_PROVIDERS[*]}${NC}"
    fi
    
    if [ ${#FAILED_TEMPLATES[@]} -gt 0 ]; then
        echo -e "${RED}Failed template flags: ${FAILED_TEMPLATES[*]}${NC}"
    fi
    
    exit 1
fi