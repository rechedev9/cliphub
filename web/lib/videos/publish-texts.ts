import type { PublishAssistant } from '../api/publish-assistant.ts';
import type { VideoPublication } from '../api/publications.ts';
import type { EditablePublishDraft } from '../publish-draft.ts';
import { publishTagsText } from '../publish-actions.ts';

export function defaultPublishDraft(videoTitle: string): EditablePublishDraft {
  return { choice: undefined, title: videoTitle, description: '', tagsText: '' };
}

export function serverPublicationHasText(publication: VideoPublication): boolean {
  return (
    publication.title !== '' ||
    publication.description !== '' ||
    publication.tags.length > 0 ||
    publication.status === 'published'
  );
}

export function withRecommendationChoice(
  draft: EditablePublishDraft,
  assistant: PublishAssistant | undefined,
): EditablePublishDraft {
  if (assistant === undefined) return draft;
  const titles = assistant.recommendations.map((recommendation) => recommendation.title);
  if (draft.choice !== undefined && titles.includes(draft.choice)) return draft;
  return { ...draft, choice: titles.find((title) => title === draft.title) };
}

export function startingPublishDraft({
  videoTitle,
  savedPublication,
  localDraft,
  assistant,
}: {
  videoTitle: string;
  savedPublication: VideoPublication | null;
  localDraft: EditablePublishDraft | null;
  assistant: PublishAssistant | undefined;
}): EditablePublishDraft {
  let draft = defaultPublishDraft(videoTitle);
  if (savedPublication !== null && serverPublicationHasText(savedPublication)) {
    draft = {
      choice: undefined,
      title: savedPublication.title,
      description: savedPublication.description,
      tagsText: publishTagsText(savedPublication.tags),
    };
  } else if (localDraft !== null) {
    draft = localDraft;
  } else if (assistant !== undefined) {
    draft = {
      choice: undefined,
      title: assistant.metadata.title,
      description: assistant.metadata.description,
      tagsText: publishTagsText(assistant.metadata.tags),
    };
  }
  return withRecommendationChoice(draft, assistant);
}
