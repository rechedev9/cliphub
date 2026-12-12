type Action =
  | "story_play"
  | "story_chapter"
  | "story_complete"
  | "compare_formats"
  | "sample_export"
  | "demo_selection"
  | "preview"
  | "download_request"
  | "service_draft"
  | "copy_link";
export function event(action: Action, value?: number) {
  window.dispatchEvent(new CustomEvent("studio:landing", { detail: { action, value } }));
}
