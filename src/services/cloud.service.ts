import fs from "fs/promises";
import path from "path";
import { execa } from "execa";
import { ensureDir, pathExists, logger } from "@appneural/cli-shared";
import { ValidationError } from "@appneural/cli-shared";

const WORKSPACE_ROOT = process.cwd();
const INFRA_ROOT = path.join(WORKSPACE_ROOT, "infra");
const MODULES = ["network", "database", "k8s"];
const DEFAULT_ENVS = ["dev", "stage", "prod"];
const WORKFLOW_PATH = path.join(WORKSPACE_ROOT, ".github", "workflows", "appneural-cloud-deploy.yml");
const PROVIDER_STATE_FILE = path.join(INFRA_ROOT, "provider.json");

export type CloudProvider = "aws" | "gcp" | "azure";

async function writeFile(target: string, contents: string): Promise<void> {
  await ensureDir(path.dirname(target));
  await fs.writeFile(target, contents, "utf-8");
}

function moduleMainTemplate(moduleName: string): string {
  return `variable "environment" {
  type        = string
  description = "APPNEURAL environment name"
}

variable "cloud_provider" {
  type        = string
  description = "APPNEURAL provider for this module"
}

locals {
  resource_prefix = "appneural-${moduleName}-\${var.environment}"
}

output "${moduleName}_summary" {
  description = "APPNEURAL summary for ${moduleName} module"
  value       = {
    environment = var.environment
    provider    = var.cloud_provider
    prefix      = local.resource_prefix
  }
}
`;
}

function moduleVariablesTemplate(): string {
  return `variable "tags" {
  type        = map(string)
  description = "APPNEURAL tags injected across resources"
  default = {
    owner = "appneural"
  }
}
`;
}

function moduleOutputsTemplate(moduleName: string): string {
  return `output "${moduleName}_tags" {
  description = "APPNEURAL propagated tags"
  value       = var.tags
}
`;
}

function backendTemplate(env: string): string {
  return `terraform {
  backend "local" {
    path = "../../.terraform/appneural-${env}.tfstate"
  }
}
`;
}

function providersTemplate(provider: CloudProvider): string {
  if (provider === "aws") {
    return `terraform {
  required_version = ">= 1.5.0"
  required_providers {
    aws = {
      source  = "hashicorp/aws"
      version = ">= 5.0"
    }
  }
}

provider "aws" {
  region = var.cloud_region
}

variable "cloud_region" {
  type    = string
  default = "us-east-1"
}
`;
  }

  if (provider === "gcp") {
    return `terraform {
  required_version = ">= 1.5.0"
  required_providers {
    google = {
      source  = "hashicorp/google"
      version = ">= 5.0"
    }
  }
}

provider "google" {
  region      = var.cloud_region
  project     = var.gcp_project
}

variable "cloud_region" {
  type    = string
  default = "us-central1"
}

variable "gcp_project" {
  type    = string
  default = "appneural"
}
`;
  }

  return `terraform {
  required_version = ">= 1.5.0"
  required_providers {
    azurerm = {
      source  = "hashicorp/azurerm"
      version = ">= 3.0"
    }
  }
}

provider "azurerm" {
  features {}
}

variable "cloud_region" {
  type    = string
  default = "eastus"
}
`;
}

function envMainTemplate(env: string, provider: CloudProvider): string {
  return `variable "environment" {
  type    = string
  default = "${env}"
}

variable "cloud_provider" {
  type    = string
  default = "${provider}"
}

module "network" {
  source         = "../../modules/network"
  environment    = var.environment
  cloud_provider = var.cloud_provider
}

module "database" {
  source         = "../../modules/database"
  environment    = var.environment
  cloud_provider = var.cloud_provider
}

module "k8s" {
  source         = "../../modules/k8s"
  environment    = var.environment
  cloud_provider = var.cloud_provider
}
`;
}

function workflowTemplate(provider: CloudProvider): string {
  return `name: APPNEURAL Cloud Deploy

on:
  push:
    branches:
      - main
    paths:
      - 'infra/**'
  workflow_dispatch:

jobs:
  deploy:
    runs-on: ubuntu-latest
    env:
      APPNEURAL_PROVIDER: ${provider}
    steps:
      - name: Checkout
        uses: actions/checkout@v4

      - name: Setup Terraform
        uses: hashicorp/setup-terraform@v3
        with:
          terraform_version: 1.6.2

      - name: Terraform Init
        working-directory: infra/envs/dev
        run: terraform init -input=false

      - name: Terraform Plan
        working-directory: infra/envs/dev
        run: terraform plan -input=false

      - name: Terraform Apply
        if: github.ref == 'refs/heads/main'
        working-directory: infra/envs/dev
        run: terraform apply -auto-approve -input=false
`;
}

async function ensureModules(): Promise<void> {
  for (const moduleName of MODULES) {
    const moduleDir = path.join(INFRA_ROOT, "modules", moduleName);
    await ensureDir(moduleDir);
    await writeFile(path.join(moduleDir, "main.tf"), moduleMainTemplate(moduleName));
    await writeFile(path.join(moduleDir, "variables.tf"), moduleVariablesTemplate());
    await writeFile(path.join(moduleDir, "outputs.tf"), moduleOutputsTemplate(moduleName));
  }
}

async function ensureEnvironment(env: string, provider: CloudProvider): Promise<void> {
  const envDir = path.join(INFRA_ROOT, "envs", env);
  await ensureDir(envDir);
  await writeFile(path.join(envDir, "main.tf"), envMainTemplate(env, provider));
  await writeFile(path.join(envDir, "backend.tf"), backendTemplate(env));
  await writeFile(path.join(envDir, "providers.tf"), providersTemplate(provider));
}

async function saveProvider(provider: CloudProvider): Promise<void> {
  await ensureDir(path.dirname(PROVIDER_STATE_FILE));
  await fs.writeFile(PROVIDER_STATE_FILE, JSON.stringify({ provider }, null, 2), "utf-8");
}

async function readProvider(): Promise<CloudProvider> {
  if (!(await pathExists(PROVIDER_STATE_FILE))) {
    throw new ValidationError("APPNEURAL cloud provider not initialized");
  }
  const raw = JSON.parse(await fs.readFile(PROVIDER_STATE_FILE, "utf-8")) as { provider: CloudProvider };
  return raw.provider;
}

export async function initCloudInfrastructure(provider: CloudProvider): Promise<void> {
  await ensureModules();
  for (const env of DEFAULT_ENVS) {
    await ensureEnvironment(env, provider);
  }
  await saveProvider(provider);
  await writeFile(WORKFLOW_PATH, workflowTemplate(provider));
  logger.info("APPNEURAL Terraform modules scaffolded");
}

export async function addCloudEnvironment(env: string): Promise<void> {
  if (!env) {
    throw new ValidationError("APPNEURAL environment required");
  }
  const provider = await readProvider();
  await ensureEnvironment(env, provider);
  logger.info(`APPNEURAL cloud environment '${env}' created`);
}

async function runTerraform(env: string, args: string[]): Promise<void> {
  const envDir = path.join(INFRA_ROOT, "envs", env);
  if (!(await pathExists(envDir))) {
    throw new ValidationError("APPNEURAL cloud environment missing", { env });
  }
  await execa("terraform", args, { cwd: envDir, stdio: "inherit" });
}

export async function planCloudEnvironment(env: string): Promise<void> {
  await runTerraform(env, ["init", "-input=false"]);
  await runTerraform(env, ["plan", "-input=false", "-out", "plan.out"]);
}

export async function deployCloudEnvironment(env: string): Promise<void> {
  await runTerraform(env, ["init", "-input=false"]);
  await runTerraform(env, ["apply", "-auto-approve", "-input=false"]);
}

export async function destroyCloudEnvironment(env: string): Promise<void> {
  await runTerraform(env, ["init", "-input=false"]);
  await runTerraform(env, ["destroy", "-auto-approve", "-input=false"]);
}
