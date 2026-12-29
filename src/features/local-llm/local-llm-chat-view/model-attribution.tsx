import type { LocalLlmModelDefinition } from "@/features/local-llm/model-registry/local-llm-models";

type ModelAttributionProps = {
  model: LocalLlmModelDefinition;
};

export function ModelAttribution({ model }: ModelAttributionProps) {
  return (
    <p className="text-xs leading-relaxed text-muted-foreground">
      <span className="sr-only">モデル </span>
      <a
        href={model.huggingFaceUrl}
        target="_blank"
        rel="noopener noreferrer"
        className="underline underline-offset-2 hover:text-foreground"
      >
        {model.label}
      </a>
      {" · "}
      <span className="sr-only">ライセンス </span>
      <a
        href={model.license.url}
        target="_blank"
        rel="noopener noreferrer"
        className="underline underline-offset-2 hover:text-foreground"
      >
        {model.license.name}
      </a>
      （{model.license.holder}）{" · "}
      <a
        href="https://huggingface.co"
        target="_blank"
        rel="noopener noreferrer"
        className="whitespace-nowrap underline underline-offset-2 hover:text-foreground"
      >
        Hugging Face
      </a>{" "}
      から取得
      {model.kind === "fusor-lfm3-omni" ? (
        <>
          {" "}
          ／{" "}
          <a
            href="https://huggingface.co/fusorlabs/lfm3-omni-2b-web"
            target="_blank"
            rel="noopener noreferrer"
            className="underline underline-offset-2 hover:text-foreground"
          >
            fusorlabs の 7bit 変換版
          </a>
          {" · "}
          <a
            href="https://github.com/fusor-rs/fusor-ai"
            target="_blank"
            rel="noopener noreferrer"
            className="underline underline-offset-2 hover:text-foreground"
          >
            fusor-ai
          </a>
          （
          <a
            href="/lfm3-omni/fusor/LICENSE"
            className="underline underline-offset-2 hover:text-foreground"
          >
            MIT
          </a>
          ・
          <a
            href="/lfm3-omni/fusor/THIRD_PARTY_LICENSES.txt"
            className="underline underline-offset-2 hover:text-foreground"
          >
            同梱ライブラリのライセンス
          </a>
          ）
        </>
      ) : null}
    </p>
  );
}
