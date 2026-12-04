import { plugin } from "bun";
import { workflowTransform } from "../workflow-plugin.ts";

void plugin(workflowTransform);
