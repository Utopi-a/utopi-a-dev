import { spawn } from "node:child_process";
import { once } from "node:events";
import path from "node:path";
import { createInterface } from "node:readline";
import { appUrl } from "./environment";

const cliPath = path.resolve(__dirname, "../../scripts/blog/blog.mjs");

/** 端末の接続情報を本物の HOME に書かないよう、使い捨ての HOME で CLI を動かす。 */
export function createBlogCli({ home }: { home: string }) {
  function start({ args }: { args: string[] }) {
    const { UTOPI_BLOG_ORIGIN: _, XDG_CONFIG_HOME: __, ...env } = process.env;
    const child = spawn(process.execPath, [cliPath, ...args, "--json"], {
      cwd: home,
      env: { ...env, HOME: home },
      stdio: ["ignore", "pipe", "pipe"],
    });
    let stderr = "";
    child.stderr.on("data", (chunk) => {
      stderr += chunk;
    });
    const lines = createInterface({ input: child.stdout })[Symbol.asyncIterator]();
    const closed = once(child, "close");

    async function read<T>() {
      const line = await lines.next();
      if (!line.done) return JSON.parse(line.value) as T;
      await closed;
      throw new Error(`blog ${args[0]} が何も出さずに終わりました: ${stderr}`);
    }

    return { read, stop: () => child.kill() };
  }

  return {
    startLogin({ name }: { name: string }) {
      return start({ args: ["login", "--name", name, "--origin", appUrl] });
    },
    run<T>(...args: string[]) {
      return start({ args }).read<T>();
    },
  };
}
