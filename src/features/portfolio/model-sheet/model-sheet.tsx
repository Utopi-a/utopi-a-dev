import {
  LOCAL_LLM_MODELS,
  type LocalLlmModality,
} from "@/features/local-llm/model-registry/local-llm-models";
import "./model-sheet.css";

const modalityLabels: Record<LocalLlmModality, string> = {
  text: "文章",
  image: "画像",
  audio: "音声",
};

/** ローカル LLM チャットで選べるモデルの一覧。チャット本体と同じ登録簿から出す */
export function ModelSheet() {
  return (
    <table className="models">
      <thead>
        <tr>
          <th scope="col">モデル</th>
          <th scope="col">入力</th>
          <th scope="col">容量</th>
        </tr>
      </thead>
      <tbody>
        {LOCAL_LLM_MODELS.map((model) => (
          <tr key={model.id}>
            <th scope="row">{model.label}</th>
            <td>{model.modalities.map((modality) => modalityLabels[modality]).join("・")}</td>
            <td>{model.estimatedDownload}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
