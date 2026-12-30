#!/usr/bin/env node
import { spawn } from "node:child_process";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { chmod, mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import path from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { parseArgs } from "node:util";

const defaultOrigin = "https://www.utopi-a.dev";
const pollIntervalMs = 3_000;
const loginTimeoutMs = 10 * 60 * 1000;
const requestTimeoutMs = 60_000;
const tokenPattern = /^[A-Za-z0-9_-]{43}$/;
const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const imageTypes = {
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".png": "image/png",
  ".webp": "image/webp",
};

const loginHint = 'pnpm blog login --name "名前" で接続してください。';

const usage = `使い方: pnpm blog <コマンド>

  login --name "Claude" [--origin URL]   この端末を接続する
  logout                                 この端末から接続の情報を消す
  list                                   記事の一覧
  read <id> [--out file.md]              原稿を読む
  create <file.md> [--short]             下書きを作る
  draft <id> <file.md>                   下書きを書き換える
  revise <id> <file.md> --note "..." [--comments id,id]
                                         改稿案を出す
  comments <id>                          未解決の修正メモ
  check <id>                             公開前の確認
  asset <image>...                       画像を追加する
  products                               登録済みの商品
  preview <id> [--open]                  確認画面の URL

  --json                                 機械向けの出力

原稿は Markdown。先頭の front matter は「title: "題名"」「tags: ["a","b"]」のように値を JSON で書く。
公開は、持ち主が確認画面で行う。`;

/** 画面に出してよい文だけを持つ失敗。ほかの例外は秘密の値を含みうるので、内容を出さない。 */
class CliError extends Error {
  constructor({ message, code = "invalid", currentRevision }) {
    super(message);
    this.code = code;
    this.currentRevision = currentRevision;
  }
}

function credentialsPath() {
  return path.join(homedir(), ".config", "utopi-blog", "credentials.json");
}

function normalizeOrigin({ value }) {
  const url = URL.canParse(value) ? new URL(value) : null;
  const isLocal = url && ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
  if (!url || !(url.protocol === "https:" || (url.protocol === "http:" && isLocal))) {
    throw new CliError({
      message: "origin は https の URL にしてください（localhost だけ http も可）。",
    });
  }
  return url.origin;
}

async function saveCredentials({ origin, token }) {
  const file = credentialsPath();
  const directory = path.dirname(file);
  await mkdir(directory, { recursive: true, mode: 0o700 });
  await chmod(directory, 0o700);
  const temporary = `${file}.${randomUUID()}`;
  await writeFile(temporary, `${JSON.stringify({ origin, token })}\n`, { mode: 0o600, flag: "wx" });
  await rename(temporary, file);
}

async function loadCredentials() {
  let saved;
  try {
    saved = JSON.parse(await readFile(credentialsPath(), "utf8"));
  } catch {
    throw new CliError({
      message: `この端末は接続されていません。\n${loginHint}`,
      code: "unauthenticated",
    });
  }
  if (typeof saved?.token !== "string" || !tokenPattern.test(saved.token)) {
    throw new CliError({
      message: `この端末は接続されていません。\n${loginHint}`,
      code: "unauthenticated",
    });
  }
  const origin = normalizeOrigin({ value: String(saved.origin) });
  const requested = process.env.UTOPI_BLOG_ORIGIN;
  if (requested && normalizeOrigin({ value: requested }) !== origin) {
    throw new CliError({
      message: `接続先が違います。この端末は ${origin} に接続しています。UTOPI_BLOG_ORIGIN を外すか、login をやり直してください。`,
      code: "unauthenticated",
    });
  }
  return { origin, token: saved.token };
}

async function send({ credentials, method = "GET", pathname, json, form }) {
  const headers = { authorization: `Bearer ${credentials.token}` };
  if (json) headers["content-type"] = "application/json";
  let response;
  try {
    response = await fetch(`${credentials.origin}/api/blog/agent${pathname}`, {
      method,
      headers,
      body: json ? JSON.stringify(json) : form,
      // 転送先が別の origin でも Bearer を送らないよう、転送を追わない
      redirect: "manual",
      signal: AbortSignal.timeout(requestTimeoutMs),
    });
  } catch {
    throw new CliError({
      message: `${credentials.origin} に届きませんでした。通信を確かめてやり直してください。`,
      code: "unavailable",
    });
  }
  if (response.status >= 300 && response.status < 400) {
    throw new CliError({
      message: `${credentials.origin} が別の URL へ転送しました。login の --origin に転送先の origin を指定してください。`,
    });
  }
  const body = await response.json().catch(() => null);
  if (!response.ok || body === null) {
    throw new CliError({
      message:
        typeof body?.error === "string"
          ? body.error
          : `サーバーの応答を読めませんでした（HTTP ${response.status}）。`,
      code:
        typeof body?.code === "string"
          ? body.code
          : response.status >= 500
            ? "unavailable"
            : "invalid",
      currentRevision: body?.currentRevision,
    });
  }
  return body;
}

async function request(options) {
  const credentials = await loadCredentials();
  try {
    return await send({ credentials, ...options });
  } catch (error) {
    if (error instanceof CliError && error.code === "unauthenticated") {
      error.message += `\n${loginHint}`;
    }
    throw error;
  }
}

const frontMatterFields = {
  id: (value) => typeof value === "string" && uuidPattern.test(value),
  revision: (value) => Number.isInteger(value) && value > 0,
  kind: (value) => value === "article" || value === "short",
  title: (value) => typeof value === "string",
  excerpt: (value) => typeof value === "string",
  tags: (value) => Array.isArray(value) && value.every((tag) => typeof tag === "string"),
};

/** 確認画面からの書き出し（src/features/blog/export/to-markdown-file.ts）と同じ形にする。 */
function formatManuscript({ meta, body }) {
  const lines = Object.keys(frontMatterFields)
    .filter((key) => meta[key] !== undefined)
    .map((key) => `${key}: ${JSON.stringify(meta[key])}`);
  return `---\n${lines.join("\n")}\n---\n\n${body}`;
}

/** 本文の前の空行 1 つは formatManuscript が足すものなので、本文に数えない。 */
function parseManuscript({ source, file }) {
  const text = source.replace(/^\uFEFF/, "").replaceAll("\r\n", "\n");
  const matched = /^---\n([\s\S]*?\n)?---(?:\n|$)/.exec(text);
  const meta = {};
  for (const line of (matched?.[1] ?? "").split("\n")) {
    if (!line.trim()) continue;
    const separator = line.indexOf(":");
    const key = line.slice(0, separator).trim();
    let value;
    try {
      value = JSON.parse(line.slice(separator + 1));
    } catch {
      value = undefined;
    }
    if (separator < 0 || !Object.hasOwn(frontMatterFields, key) || !frontMatterFields[key](value)) {
      throw new CliError({
        message: `${file} の front matter を読めません: ${line}\n値は JSON で書いてください（例 title: "題名"、tags: ["a","b"]）。使える項目は ${Object.keys(frontMatterFields).join("、")} です。`,
      });
    }
    meta[key] = value;
  }
  const body = matched ? text.slice(matched[0].length).replace(/^\n/, "") : text;
  return { meta, body };
}

async function readManuscript({ file }) {
  let source;
  try {
    source = await readFile(file, "utf8");
  } catch (error) {
    throw new CliError({ message: `${file} を読めません（${error.code}）。` });
  }
  return parseManuscript({ source, file });
}

/** 書いている途中で止まっても、元の原稿が欠けないように置き換える。 */
async function replaceManuscript({ file, meta, body }) {
  const temporary = path.join(path.dirname(file), `.${path.basename(file)}.${randomUUID()}`);
  try {
    await writeFile(temporary, formatManuscript({ meta, body }), { flag: "wx" });
    await rename(temporary, file);
  } catch (error) {
    await rm(temporary, { force: true });
    throw new CliError({ message: `${file} に書き込めません（${error.code}）。` });
  }
}

function toContent({ meta, body }) {
  return { title: meta.title ?? "", excerpt: meta.excerpt ?? "", body, tags: meta.tags ?? [] };
}

function requireRevision({ meta, id, file }) {
  if (meta.id && meta.id !== id) {
    throw new CliError({ message: `${file} は別の記事（${meta.id}）の原稿です。` });
  }
  if (!meta.revision) {
    throw new CliError({
      message: `${file} の front matter に revision がありません。pnpm blog read ${id} --out <新しいファイル> で読んだ原稿を直してください。`,
    });
  }
  return meta.revision;
}

async function withRereadHint({ id, run }) {
  try {
    return await run();
  } catch (error) {
    if (!(error instanceof CliError) || !["conflict", "stale"].includes(error.code)) throw error;
    throw new CliError({
      message: `${error.message}\npnpm blog read ${id} --out <新しいファイル> で今の原稿を読み直し、そこに変更を入れてから、もう一度実行してください。`,
      code: error.code,
      currentRevision: error.currentRevision,
    });
  }
}

function requireId({ value }) {
  if (!value || !uuidPattern.test(value)) {
    throw new CliError({
      message: "記事の id を指定してください。pnpm blog list で確かめられます。",
    });
  }
  return value;
}

function requireFile({ value }) {
  if (!value) throw new CliError({ message: "原稿のファイルを指定してください。" });
  return value;
}

const commands = {
  async login({ options, print }) {
    const name = options.name?.trim();
    if (!name || name.length > 60) {
      throw new CliError({
        message: '接続の名前を 60 文字までで指定してください（例 --name "Claude"）。',
      });
    }
    const origin = normalizeOrigin({
      value: options.origin ?? process.env.UTOPI_BLOG_ORIGIN ?? defaultOrigin,
    });
    const credentials = { origin, token: randomBytes(32).toString("base64url") };
    await saveCredentials(credentials);
    const hash = createHash("sha256").update(credentials.token).digest("hex");
    const url = `${origin}/lab/blog/connections?${new URLSearchParams({ connect: hash, name })}`;
    const confirmationCode = `${hash.slice(0, 4)}-${hash.slice(4, 8)}`;
    print({
      data: { status: "waiting", url, confirmationCode },
      text: `持ち主がログインしているブラウザで開き、確認コードが同じなら「許可する」を押してください。\n\n${url}\n\n確認コード: ${confirmationCode}\n\n許可を待っています（10 分まで）。`,
    });

    const deadline = Date.now() + loginTimeoutMs;
    while (Date.now() < deadline) {
      try {
        await send({ credentials, pathname: "/me" });
        print({ data: { status: "connected", origin }, text: "接続しました。" });
        return;
      } catch (error) {
        const canRetry =
          error instanceof CliError && ["unauthenticated", "unavailable"].includes(error.code);
        if (!canRetry) throw error;
      }
      await sleep(pollIntervalMs);
    }
    throw new CliError({
      message: "10 分以内に許可されませんでした。login をやり直してください。",
      code: "unauthenticated",
    });
  },

  async logout({ print }) {
    const connectionsUrl = await loadCredentials().then(
      ({ origin }) => `${origin}/lab/blog/connections`,
      () => null,
    );
    await rm(credentialsPath(), { force: true });
    print({
      data: { status: "logged-out", connectionsUrl },
      text: `この端末から接続の情報を消しました。${connectionsUrl ? `\n接続そのものは ${connectionsUrl} で取り消せます。` : ""}`,
    });
  },

  async list({ print }) {
    const { posts } = await request({ pathname: "/posts" });
    print({
      data: { posts },
      text:
        posts
          .map((post) => {
            const notes = [
              post.kind === "short" ? "短文" : "記事",
              post.isPublished ? "公開中" : "下書き",
              post.isPublished && post.hasUnpublishedChanges && "未公開の変更あり",
              post.openCommentCount > 0 && `メモ ${post.openCommentCount} 件`,
              post.pendingProposalCount > 0 && `改稿案 ${post.pendingProposalCount} 件`,
            ].filter(Boolean);
            return `${post.id}  ${post.title || post.lead || "（題名なし）"}\n  ${notes.join("・")}`;
          })
          .join("\n") || "記事はありません。",
    });
  },

  async read({ positionals, options, print }) {
    const id = requireId({ value: positionals[0] });
    const { post } = await request({ pathname: `/posts/${id}` });
    const { revision, kind, title, excerpt, tags, body } = post;
    const manuscript = formatManuscript({
      meta: { id, revision, kind, title, excerpt, tags },
      body,
    });
    if (!options.out) {
      if (options.json) print({ data: { post } });
      else process.stdout.write(manuscript);
      return;
    }
    try {
      await writeFile(options.out, manuscript, { flag: "wx" });
    } catch (error) {
      throw new CliError({
        message:
          error.code === "EEXIST"
            ? `${options.out} はすでにあります。書きかけを消さないよう、別の名前を指定してください。`
            : `${options.out} に書き込めません（${error.code}）。`,
      });
    }
    print({
      data: { file: options.out, id, revision },
      text: `${options.out} に書きました（版 ${revision}）。`,
    });
  },

  async create({ positionals, options, print }) {
    const file = requireFile({ value: positionals[0] });
    const { meta, body } = await readManuscript({ file });
    if (meta.revision) {
      throw new CliError({
        message: `${file} は作成済みです。draft か revise を使ってください。`,
      });
    }
    if (options.short && meta.kind === "article") {
      throw new CliError({ message: `${file} の kind は "article" です。--short と合いません。` });
    }
    const id = meta.id ?? randomUUID();
    const kind = options.short ? "short" : (meta.kind ?? "article");
    const content = toContent({ meta, body });
    const { title, excerpt, tags } = content;
    const draftMeta = { id, kind, title, excerpt, tags };
    // 応答が届かずにやり直しても同じ id で送れるよう、送る前に書き戻す
    await replaceManuscript({ file, meta: draftMeta, body });
    const { saved } = await withRereadHint({
      id,
      run: async () => {
        const created = await request({
          method: "POST",
          pathname: "/posts",
          json: { id, kind, content },
        });
        // 手元の古い原稿に進んだ版の番号を付けると、次の改稿案がその間の編集を消す内容になる
        if (created.saved.revision !== 1) {
          throw new CliError({
            message: "作成済みで、その後に編集されています。",
            code: "conflict",
            currentRevision: created.saved.revision,
          });
        }
        return created;
      },
    });
    await replaceManuscript({ file, meta: { ...draftMeta, revision: saved.revision }, body });
    print({
      data: { saved },
      text: `下書きを作りました。\nid: ${saved.postId}（版 ${saved.revision}）`,
    });
  },

  async draft({ positionals, print }) {
    const id = requireId({ value: positionals[0] });
    const file = requireFile({ value: positionals[1] });
    const { meta, body } = await readManuscript({ file });
    const expectedRevision = requireRevision({ meta, id, file });
    const { saved } = await withRereadHint({
      id,
      run: () =>
        request({
          method: "PUT",
          pathname: `/posts/${id}/draft`,
          json: { expectedRevision, content: toContent({ meta, body }) },
        }),
    });
    await replaceManuscript({ file, meta: { ...meta, id, revision: saved.revision }, body });
    print({ data: { saved }, text: `下書きを保存しました（版 ${saved.revision}）。` });
  },

  async revise({ positionals, options, print }) {
    const id = requireId({ value: positionals[0] });
    const file = requireFile({ value: positionals[1] });
    const note = options.note?.trim();
    if (!note) throw new CliError({ message: "何を直したかを --note に書いてください。" });
    const commentIds = (options.comments ?? "")
      .split(",")
      .map((commentId) => commentId.trim())
      .filter(Boolean);
    const { meta, body } = await readManuscript({ file });
    const baseRevision = requireRevision({ meta, id, file });
    const { proposalId } = await withRereadHint({
      id,
      run: () =>
        request({
          method: "POST",
          pathname: `/posts/${id}/proposals`,
          json: { baseRevision, content: toContent({ meta, body }), note, commentIds },
        }),
    });
    print({
      data: { proposalId },
      text: "改稿案を出しました。持ち主が確認画面で反映するかを決めます。",
    });
  },

  async comments({ positionals, print }) {
    const id = requireId({ value: positionals[0] });
    const { revision, comments } = await request({ pathname: `/posts/${id}/comments` });
    const open = comments.filter((comment) => comment.resolvedAt === null);
    print({
      data: { revision, comments: open },
      text:
        open
          .map((comment) => {
            const quote = comment.quote
              ? `\n${comment.quote.replace(/^/gm, "  > ")}`
              : "（記事全体）";
            return `${comment.id}${quote}\n  ${comment.body.replaceAll("\n", "\n  ")}`;
          })
          .join("\n\n") || "未解決の修正メモはありません。",
    });
  },

  async check({ positionals, print }) {
    const id = requireId({ value: positionals[0] });
    const { revision, issues } = await request({ pathname: `/posts/${id}/check` });
    print({
      data: { revision, issues },
      text:
        issues
          .map(({ level, line, message }) => {
            const place = line === undefined ? "" : `${line} 行目: `;
            return `${level === "error" ? "公開できない" : "確認"}  ${place}${message}`;
          })
          .join("\n") || "問題は見つかりませんでした。",
    });
    if (issues.some(({ level }) => level === "error")) process.exitCode = 1;
  },

  async asset({ positionals, options, print }) {
    if (positionals.length === 0) {
      throw new CliError({ message: "画像のファイルを指定してください。" });
    }
    const assets = [];
    for (const file of positionals) {
      const type = imageTypes[path.extname(file).toLowerCase()];
      if (!type) {
        throw new CliError({
          message: `${file} は追加できません。使える形式は ${Object.keys(imageTypes).join("、")} です。`,
        });
      }
      let bytes;
      try {
        bytes = await readFile(file);
      } catch (error) {
        throw new CliError({ message: `${file} を読めません（${error.code}）。` });
      }
      const form = new FormData();
      form.set("file", new File([bytes], path.basename(file), { type }));
      const { asset } = await request({ method: "POST", pathname: "/assets", form });
      assets.push(asset);
      // 後の画像で失敗しても、追加できた分を使えるように 1 枚ずつ出す
      if (!options.json) print({ text: `![](${asset.url})  ${file}` });
    }
    if (options.json) print({ data: { assets } });
  },

  async products({ print }) {
    const { products } = await request({ pathname: "/products" });
    print({
      data: { products },
      text:
        products
          .map(
            ({ id, name, isArchived }) =>
              `::product[${id}]  ${name}${isArchived ? "（取り扱い終了）" : ""}`,
          )
          .join("\n") || "登録済みの商品はありません。",
    });
  },

  async preview({ positionals, options, print }) {
    const id = requireId({ value: positionals[0] });
    const { origin } = await loadCredentials();
    const url = `${origin}/lab/blog/manage/${id}`;
    print({ data: { url }, text: url });
    if (!options.open) return;
    const [command, ...args] = {
      darwin: ["open"],
      win32: ["rundll32", "url.dll,FileProtocolHandler"],
    }[process.platform] ?? ["xdg-open"];
    await new Promise((resolve, reject) => {
      const child = spawn(command, [...args, url], { stdio: "ignore", detached: true });
      child.once("error", () =>
        reject(new CliError({ message: "ブラウザを開けませんでした。URL を直接開いてください。" })),
      );
      child.once("spawn", () => {
        child.unref();
        resolve();
      });
    });
  },
};

const commandOptions = {
  login: { name: { type: "string" }, origin: { type: "string" } },
  read: { out: { type: "string" } },
  create: { short: { type: "boolean" } },
  revise: { note: { type: "string" }, comments: { type: "string" } },
  preview: { open: { type: "boolean" } },
};

const [commandName, ...args] = process.argv.slice(2);
const isJson = args.includes("--json");

function print({ data, text }) {
  process.stdout.write(`${isJson ? JSON.stringify(data) : text}\n`);
}

try {
  if (!commandName || ["help", "--help", "-h"].includes(commandName)) {
    process.stdout.write(`${usage}\n`);
  } else if (!Object.hasOwn(commands, commandName)) {
    throw new CliError({ message: `「${commandName}」というコマンドはありません。\n\n${usage}` });
  } else {
    let parsed;
    try {
      parsed = parseArgs({
        args,
        allowPositionals: true,
        options: { json: { type: "boolean" }, ...commandOptions[commandName] },
      });
    } catch {
      throw new CliError({ message: `${commandName} の指定が正しくありません。\n\n${usage}` });
    }
    await commands[commandName]({
      positionals: parsed.positionals,
      options: parsed.values,
      print,
    });
  }
} catch (error) {
  const { message, code, currentRevision } =
    error instanceof CliError
      ? error
      : { message: `予期しない失敗です（${error?.code ?? error?.name}）。`, code: "unavailable" };
  process.stderr.write(
    `${isJson ? JSON.stringify({ error: message, code, currentRevision }) : message}\n`,
  );
  process.exitCode = 1;
}
