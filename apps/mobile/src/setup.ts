// Must run before Hono is imported anywhere (see index.ts).
import { installWebGlobals } from "./server/web";

installWebGlobals();
