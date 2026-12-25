import { useAtomValue } from "@effect/atom-react";
import { readAloudButtonAction } from "@t3tools/client-runtime/read-aloud";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { DEFAULT_READ_ALOUD_SETTINGS } from "@t3tools/contracts/readAloud";
import { useGT, useMessages } from "gt-react";
import { Volume2Icon } from "lucide-react";
import { useEffect, useId, useRef, useSyncExternalStore } from "react";

import { useClientSettings } from "~/hooks/useSettings";
import { readAloudController } from "~/speech/readAloud";
import { useDictationShortcut } from "~/speech/useDictationShortcut";
import { useEnvironmentSpeechInput } from "~/speech/useEnvironmentSpeechInput";
import { TextFieldSpeechControls } from "~/speech/useTextFieldSpeech";
import { usePrimaryEnvironmentId } from "~/state/environments";
import { primaryServerKeybindingsAtom } from "~/state/server";
import { resolveSpeechPresentation, StopGlyph } from "../chat/ComposerSpeechButton";
import { Button } from "../ui/button";

type CommanderAudioProps = {
  onTranscript: (text: string) => void;
  response: string;
};

export function CommanderAudio(props: CommanderAudioProps) {
  const environmentId = usePrimaryEnvironmentId();
  const gt = useGT();
  return (
    <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
      {environmentId ? (
        <VoiceControls key={environmentId} environmentId={environmentId} {...props} />
      ) : (
        <>
          <span>{gt`Voice input unavailable`}</span>
          <ReadResponse response={props.response} disabled={false} />
        </>
      )}
    </div>
  );
}

function VoiceControls({
  environmentId,
  onTranscript,
  response,
}: CommanderAudioProps & { environmentId: EnvironmentId }) {
  const gt = useGT();
  const m = useMessages();
  const ownerKey = `commander-${useId()}`;
  const targetRef = useRef<HTMLDivElement>(null);
  const keybindings = useAtomValue(primaryServerKeybindingsAtom);
  const mode = useClientSettings((settings) => settings.voiceShortcutMode);
  const speech = useEnvironmentSpeechInput({
    environmentId,
    ownerKey,
    cleanup: false,
    readsActivity: false,
    readDraft: () => ({ text: "", selection: { start: 0, end: 0 } }),
    commitDraft: (text) => {
      if (text.trim()) onTranscript(text.trim());
    },
  });
  const shortcutLabel = useDictationShortcut({
    keybindings,
    speech,
    disabled: false,
    terminalOpen: false,
    modelPickerOpen: false,
    targetRef,
    ownsFocus: () => {
      const dialog = targetRef.current?.closest('[role="dialog"]');
      return Boolean(
        dialog && dialog.ownerDocument.activeElement?.closest('[role="dialog"]') === dialog,
      );
    },
  });
  const { status, active } = resolveSpeechPresentation(speech.state, null, m);
  const hint = !speech.available
    ? speech.busyElsewhere
      ? gt`Microphone in use`
      : gt`Voice input unavailable. Check Voice settings.`
    : !shortcutLabel
      ? gt`Dictate`
      : mode === "toggle"
        ? gt`Press ${{ shortcut: shortcutLabel }} to dictate`
        : gt`Hold ${{ shortcut: shortcutLabel }} to talk`;
  return (
    <>
      <div ref={targetRef} className="flex min-w-0 items-center gap-1">
        <TextFieldSpeechControls speech={{ ...speech, ownerKey, shortcutLabel }} />
        {speech.state.phase !== "error" && <span role="status">{status ?? hint}</span>}
        {active && (
          <Button size="xs" variant="ghost" onClick={speech.cancel}>
            {gt`Cancel`}
          </Button>
        )}
      </div>
      <ReadResponse
        key={(active || speech.busyElsewhere ? "busy" : "ready") + response}
        response={response}
        disabled={active || speech.busyElsewhere}
      />
    </>
  );
}

function ReadResponse({ response, disabled }: { response: string; disabled: boolean }) {
  const gt = useGT();
  const id = `commander-response-${useId()}`;
  const settings = useClientSettings((value) => value.readAloud);
  const state = useSyncExternalStore(
    readAloudController.subscribe,
    readAloudController.getSnapshot,
  );
  const action = readAloudButtonAction(state, id);
  const stopping = action === "stop" || action === "cancel";

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Stop only this dialog's playback when the response changes, recording begins or the dialog closes.
  useEffect(
    () => () => {
      if (readAloudController.getSnapshot().id === id) readAloudController.stop();
    },
    [id],
  );

  return (
    <>
      <Button
        size="xs"
        variant="outline"
        disabled={disabled || !response.trim()}
        onClick={() =>
          void readAloudController.toggle(
            id,
            response,
            settings.provider === "system"
              ? settings
              : { ...DEFAULT_READ_ALOUD_SETTINGS, provider: "system" },
          )
        }
      >
        {stopping ? <StopGlyph /> : <Volume2Icon />}
        {stopping ? gt`Stop reading` : action === "resume" ? gt`Resume reading` : gt`Read aloud`}
      </Button>
      {state.id === id && state.error && <span role="alert">{state.error}</span>}
    </>
  );
}
