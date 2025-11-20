import { Command } from "commander";
import { logger } from "@appneural/cli-shared";
import { withTelemetry } from "@appneural/cli-shared";
import { withSpinner } from "@appneural/cli-shared";
import {
  CloudProvider,
  addCloudEnvironment,
  deployCloudEnvironment,
  destroyCloudEnvironment,
  initCloudInfrastructure,
  planCloudEnvironment
} from "../services/cloud.service.js";
import { ValidationError } from "@appneural/cli-shared";

const PROVIDERS: CloudProvider[] = ["aws", "gcp", "azure"];

export function registerCloudCommands(program: Command): void {
  const cloud = program.command("cloud").description("APPNEURAL cloud infrastructure automation");

  cloud
    .command("init")
    .description("Generate APPNEURAL Terraform boilerplate")
    .requiredOption("--provider <provider>", "Cloud provider (aws|gcp|azure)")
    .action((options: { provider: CloudProvider }) =>
      withTelemetry("cloud:init", async () => {
        if (!PROVIDERS.includes(options.provider)) {
          throw new ValidationError("APPNEURAL provider unsupported", { provider: options.provider });
        }
        await withSpinner("Scaffolding APPNEURAL cloud modules", () => initCloudInfrastructure(options.provider));
        logger.success(`APPNEURAL cloud initialized for provider ${options.provider}`);
      })
    );

  cloud
    .command("env add <env>")
    .description("Create an APPNEURAL Terraform environment")
    .action((env: string) =>
      withTelemetry("cloud:env:add", async () => {
        if (!env) {
          throw new ValidationError("APPNEURAL environment name required");
        }
        await withSpinner("Adding APPNEURAL cloud environment", () => addCloudEnvironment(env));
        logger.success(`APPNEURAL environment '${env}' ready`);
      })
    );

  cloud
    .command("plan <env>")
    .description("Run terraform plan for the APPNEURAL environment")
    .action((env: string) =>
      withTelemetry("cloud:plan", async () => {
        await withSpinner(`Planning APPNEURAL cloud ${env}`, () => planCloudEnvironment(env), "orbit");
        logger.success(`APPNEURAL terraform plan for '${env}' complete`);
      })
    );

  cloud
    .command("deploy <env>")
    .description("Apply terraform for the APPNEURAL environment")
    .action((env: string) =>
      withTelemetry("cloud:deploy", async () => {
        await withSpinner(`Deploying APPNEURAL cloud ${env}`, () => deployCloudEnvironment(env), "ignite");
        logger.success(`APPNEURAL terraform deploy for '${env}' complete`);
      })
    );

  cloud
    .command("destroy <env>")
    .description("Destroy terraform resources for the APPNEURAL environment")
    .action((env: string) =>
      withTelemetry("cloud:destroy", async () => {
        await withSpinner(`Destroying APPNEURAL cloud ${env}`, () => destroyCloudEnvironment(env));
        logger.success(`APPNEURAL terraform destroy for '${env}' complete`);
      })
    );
}
