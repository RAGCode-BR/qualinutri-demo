import { existsSync } from "node:fs";
import type { Plugin } from "vite";
import { resolveTwin } from "../src/demo/twins/resolveTwin";

/** Troca serviços e autenticação pelos gêmeos simulados da demonstração. */
export function demoTwins(): Plugin {
  let root = process.cwd();
  let cloud = false;
  return {
    name: "qualinutri-demo-twins",
    enforce: "pre",
    configResolved(config) {
      root = config.root;
      cloud = config.env.VITE_CLOUD_WORKSPACE === "1";
    },
    async resolveId(source, importer, options) {
      if (!importer || source.startsWith("\0")) return null;
      const resolved = await this.resolve(source, importer, { ...options, skipSelf: true });
      if (!resolved || resolved.external) return null;
      return resolveTwin(resolved.id, importer, root, existsSync, cloud);
    },
  };
}
