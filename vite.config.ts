import fs from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";
import path from "node:path";
import react from "@vitejs/plugin-react";
import type { NormalizedOutputOptions, OutputBundle, PluginContext } from "rollup";
import { type Connect, defineConfig, type UserConfig, type ViteDevServer } from "vite";
import { viteSingleFile } from "vite-plugin-singlefile";
import { builtinModsPayload } from "./scripts/builtinMods.mjs";
import { devBuildNumber as nextDevBuildNumber, versionDefines } from "./scripts/version.mjs";

/**
 * Whether article bodies may carry raw HTML, rendered through
 * `dangerouslySetInnerHTML`. Off in the official build: an `.html` body is
 * shown as escaped text, and raw HTML inside a markdown body is escaped too,
 * so a pack cannot inject its own markup into the page. Turn this to `true`
 * (and rebuild) if you compile from source and want the old behaviour.
 * The CLI builds use esbuild rather than this config, so they carry the same
 * value in their own `define` — keep them in step.
 */
const ACCEPT_HTML = false;

export default defineConfig(({ mode }) => {
  return {
    plugins: [
      viteSingleFile({ removeViteModuleLoader: true }),
      react({}),
      base64Loader(),
      builtinModsFolder(),
      examplePacks(),
      outputName(),
      builtPage(),
      devBuildNumber(),
    ],
    base: "",
    root: `src`,
    publicDir: `../public`,
    define: {
      DEBUG: mode === "development",
      __XPEDIA_ALLOW_HTML__: JSON.stringify(ACCEPT_HTML),
      // The version and the build number are frozen into the bundle, so a copy
      // of the page prints its own numbers rather than reading them from the
      // machine it happens to run on. The dev server is the exception: it has no
      // bundle to freeze one into, and injects a number into each page instead,
      // so its constants must stay empty for that tag to be used.
      ...versionDefines({ bump: mode !== "development", dev: mode === "development" }),
    },
    build: {
      assetsInlineLimit: 1000000,
      sourcemap: true,
      // Always minified: the single file, the exported pages and the CLI shell
      // all carry this bundle, so readable output would bloat every one of them
      minify: true,
      cssMinify: true,
      outDir: `../build`,
      emptyOutDir: true,
      rollupOptions: {
        output: { entryFileNames: "bundle.js" },
      },
    },
  } as UserConfig;
});

/**
 * Writes the built pedia as `xpedia.html` rather than `index.html`.
 *
 * Vite names the output after the source page (`src/index.html`), and that name
 * has to stay: it is what the dev server serves at `/`. The published pedia,
 * though, is one file people keep and open by name, so the build renames it.
 * It is a rename rather than `rollupOptions.input` because the dev entry and
 * the built entry would otherwise need separate source files.
 *
 * The rename happens on the emitted asset, not on disk afterwards, so the
 * build's own report names the file the build actually produced.
 */
function outputName() {
  return {
    name: "output-name",
    apply: "build" as const,
    // After `vite-plugin-singlefile`, which builds the page in its own
    // `generateBundle`; renaming earlier would have it re-emit `index.html`.
    // Re-emit through `emitFile`: assigning a new key onto `bundle` is
    // ignored by Rolldown (Vite 8), but `emitFile` is the supported way.
    enforce: "post" as const,
    generateBundle(this: PluginContext, _options: NormalizedOutputOptions, bundle: OutputBundle) {
      for (const [key, asset] of Object.entries(bundle)) {
        if (asset.fileName !== "index.html") continue;
        this.emitFile({ type: "asset", fileName: "xpedia.html", source: asset.source });
        delete bundle[key];
      }
    },
  };
}

/**
 * Injects a fresh build number into the dev server's page.
 *
 * `define` cannot do this: it is evaluated once, when the config loads, so every
 * page the server ever serves would carry the number it started with. The dev
 * server does not serve a bundle from disk, it serves `index.html` and lets the
 * browser pull modules, so the page itself is the place a per-request number can
 * go.
 *
 * The number is written into a `<meta>` tag that the app reads once at startup.
 * A reload therefore claims a number, and two tabs or two machines can be
 * ordered by it. Numbers are spent on reloads that changed nothing, which leaves
 * gaps; the point is only that a higher number means later code.
 *
 * Production is untouched: the build bakes the number in through `define`, and
 * this plugin only applies when serving.
 */
function devBuildNumber() {
  return {
    name: "dev-build-number",
    apply: "serve" as const,
    transformIndexHtml(html: string) {
      const number = nextDevBuildNumber();
      return {
        html,
        tags: [
          {
            tag: "meta",
            attrs: { name: "xpedia-build", content: String(number) },
            injectTo: "head-prepend" as const,
          },
        ],
      };
    },
  };
}

/**
 * Serves the last production build during development.
 *
 * The export needs the whole app as one inline bundle, which only the build
 * produces (`vite-plugin-singlefile`). Without this, export could only be tested
 * from the build output, and the dev page would export a shell that cannot run.
 */
function builtPage() {
  return {
    name: "built-page",
    apply: "serve" as const,
    configureServer(server: ViteDevServer) {
      server.middlewares.use("/xpedia-built.html", (_req: IncomingMessage, res: ServerResponse) => {
        const file = `${import.meta.dirname}/build/xpedia.html`;
        if (!fs.existsSync(file)) {
          res.statusCode = 404;
          res.end("Run `npm run build` first");
          return;
        }
        res.setHeader("Content-Type", "text/html");
        res.end(fs.readFileSync(file));
      });
    },
  };
}

/**
 * `?base64` imports (wasm payloads): Vite 7's asset plugin resolved the
 * query, but Rolldown (Vite 8) tries to open the file literally — including
 * the `?` — and fails on Windows (os error 123). So the plugin has to claim
 * the id itself and read the file in `load`, before any fs access.
 */
function base64Loader() {
  const prefix = "\0base64:";
  return {
    name: "base64-loader",
    // Must claim the id before Vite's own asset resolver returns it with the
    // query still attached: Rolldown then tries to open that path on disk,
    // and `?` is illegal in a Windows filename (os error 123).
    enforce: "pre" as const,
    resolveId(id: string, importer?: string) {
      const [file, query] = id.split("?");
      if (query !== "base64") return null;
      const resolved =
        importer && (file.startsWith(".") || file.startsWith("/"))
          ? path.resolve(path.dirname(importer.split("?")[0]), file)
          : file;
      return prefix + resolved;
    },
    load(id: string) {
      if (!id.startsWith(prefix)) return null;
      const file = id.slice(prefix.length);
      const base64 = fs.readFileSync(file).toString("base64");
      return `export default '${base64}';`;
    },
  };
}

/**
 * Serves `misc/modpackExamples` for the developer view's "load from URL" field.
 *
 * A real modpack is far too large for the browser tools that push files into a
 * page (5 MiB), so testing a full pack means the page fetching the archive
 * itself. This route makes that possible from the dev server, replacing the
 * separate `cors-server.js` that had to be started by hand.
 *
 * Only the *dev server* gets this: a release build serves nothing but its own
 * page, and `__XPEDIA_DEV_PACKS__` is empty there, so the field starts blank.
 *
 * The examples are read straight from disk on each request rather than being
 * bundled, so dropping a new archive into the folder needs no restart.
 */
function examplePacks() {
  /** URL prefix the page uses, see `examplePacksUrl` in `src/packUrl.ts` */
  const prefix = "/example-packs/";

  return {
    name: "example-packs",

    // The address is only meaningful where the middleware exists, so the dev
    // server publishes it and every other build says "no such route": a release
    // build serves nothing but its own page, and its field starts blank
    config(config: UserConfig, env: { command: string }) {
      const define = config.define ?? {};
      define.__XPEDIA_DEV_PACKS__ = JSON.stringify(env.command === "serve" ? prefix : "");
      return { define };
    },

    configureServer(server: ViteDevServer) {
      const root = `${import.meta.dirname}/misc/modpackExamples`;
      server.middlewares.use(
        prefix,
        (req: IncomingMessage, res: ServerResponse, next: Connect.NextFunction) => {
          const name = decodeURIComponent(String(req.url ?? "").split("?")[0]).replace(/^\/+/, "");

          // The examples are not part of the repository, so a fresh clone has no
          // folder to list. That is not an error: the developer view simply has
          // nothing to offer, and the file name can still be typed by hand once
          // the folder is filled.
          const present = fs.existsSync(root);

          // The bare prefix lists what is available, so the developer view can
          // offer the packs by name instead of making the file name be typed from
          // memory. Archives only: the folder also holds extracted copies.
          if (!name) {
            const listing = !present
              ? []
              : fs
                  .readdirSync(root, { withFileTypes: true })
                  .filter((entry) => entry.isFile() && /\.(zip|rar)$/i.test(entry.name))
                  .map((entry) => ({
                    name: entry.name,
                    size: fs.statSync(path.join(root, entry.name)).size,
                  }))
                  .sort((a, b) => a.name.localeCompare(b.name));
            res.setHeader("Content-Type", "application/json");
            res.setHeader("Cache-Control", "no-store");
            res.end(JSON.stringify(listing));
            return;
          }

          if (!present) return next();

          // `misc/modpackExamples` is outside the dev server's root, so this route
          // is the only way to reach it — but it still must not serve anything
          // else on disk, hence the containment check
          const file = path.resolve(root, name);
          if (!file.startsWith(path.resolve(root) + path.sep)) return next();
          const stat = fs.statSync(file, { throwIfNoEntry: false });
          if (!stat?.isFile()) return next();
          res.setHeader("Content-Type", "application/octet-stream");
          res.setHeader("Content-Length", stat.size);
          // The page is served from the same origin, so no CORS header is needed;
          // `no-store` keeps a rebuilt archive from being served from cache
          res.setHeader("Cache-Control", "no-store");
          fs.createReadStream(file).pipe(res);
        },
      );
    },
  };
}

/**
 * The builtin mods, compiled in from the plain `src/builtinMods` folder.
 *
 * They are authored as ordinary files, so editing a string in a language file
 * needs no repacking, but they are shipped compressed: see
 * `scripts/builtinMods.mjs`, the one container implementation.
 */
function builtinModsFolder() {
  const virtualId = "\0builtin-mods";

  return {
    name: "builtin-mods",

    resolveId(id: string) {
      if (id.endsWith("?builtinMods")) return virtualId;
    },

    load(this: PluginContext, id: string) {
      if (id !== virtualId) return null;

      const root = `${import.meta.dirname}/src/builtinMods`;
      // A change to a file has to rebuild this module, not serve a stale copy
      const gzipped = builtinModsPayload(root, (full) => this.addWatchFile(full));
      return `export default '${gzipped}';`;
    },

    // A language file has no module of its own to update, so a change to one
    // reloads the page instead of leaving the old strings on screen. But a
    // reload on its own is not enough: an edit to a file already walked by the
    // last build left the virtual module cached in the module graph, and the
    // reload re-read that cached payload, so the old strings came back until
    // the dev server was restarted. The module has to be invalidated too, so
    // the reload re-runs `load` and re-packs the edited files. Nothing imports
    // these files directly, so the watcher has to be told about the folder:
    // otherwise the first edit after starting the server is missed, and a file
    // added afterwards — which the last build never walked and never registered
    // with `addWatchFile` — would stay out of the container until a restart.
    // A deletion is the same case, so `unlink` is included.
    configureServer(server: ViteDevServer) {
      const root = `${import.meta.dirname}/src/builtinMods`;
      server.watcher.add(root);
      // The About article is ported from the readme before every start, so a
      // readme edit only reaches it on the next start; watching it too makes
      // the same edit reload the page instead.
      const readme = `${import.meta.dirname}/readme.md`;
      server.watcher.add(readme);
      const rebuild = (file: string) => {
        const at = file.replace(/\\/g, "/");
        if (!at.includes("/src/builtinMods/") && at !== readme.replace(/\\/g, "/")) return;
        const module = server.moduleGraph.getModuleById(virtualId);
        if (module) server.moduleGraph.invalidateModule(module);
        server.ws.send({ type: "full-reload" });
      };
      server.watcher.on("add", rebuild);
      server.watcher.on("change", rebuild);
      server.watcher.on("unlink", rebuild);
    },
  };
}
