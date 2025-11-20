import { Command } from "commander";
import { registerCloudCommands } from "./commands/cloud.js";

export default function register(program: Command): void {
  registerCloudCommands(program);
}
