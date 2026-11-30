import { Notice } from "@/components/ui/notice";
import { errorMessage, type CitizenMessages, type Widen } from "@/lib/citizen/messages-core";
import type { ActionError } from "@/lib/citizen/use-citizen-case";

export function ActionErrorNotice({
  error,
  m,
  onDismiss,
  fieldsMessage,
}: {
  error: ActionError | null;
  m: Widen<CitizenMessages>;
  onDismiss: () => void;
  /** Shown instead of the server's message when the form marks the refused fields. */
  fieldsMessage?: string;
}) {
  if (!error) return null;
  return (
    <Notice
      tone="danger"
      size="md"
      onDismiss={onDismiss}
      dismissLabel={m.common.close}
      className="animate-fade-in"
    >
      {/* A form that marks the refused fields itself says so in the citizen's words: the
          server's general sentence is Italian. */}
      {error.fields && fieldsMessage
        ? fieldsMessage
        : (error.serverMessage ?? errorMessage(m, error.code))}
    </Notice>
  );
}
