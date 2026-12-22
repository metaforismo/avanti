"use client";

import { Camera, RotateCcw } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import type { ChecklistItem } from "@avanti/contracts";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Field, Select } from "@/components/ui/field";
import { Notice } from "@/components/ui/notice";
import { Spinner } from "@/components/ui/spinner";
import { withMember } from "@/lib/console/labels";

/** True on a computer with a webcam: a phone's own file picker already offers its camera. */
export function useWebcam() {
  const [present, setPresent] = useState(false);
  useEffect(() => {
    if (!navigator.mediaDevices?.enumerateDevices) return;
    if (!window.matchMedia("(pointer: fine)").matches) return;
    let gone = false;
    const look = () =>
      navigator.mediaDevices.enumerateDevices().then(
        (devices) => !gone && setPresent(devices.some((device) => device.kind === "videoinput")),
        () => undefined,
      );
    void look();
    // A document camera plugged in while the dossier is open.
    navigator.mediaDevices.addEventListener?.("devicechange", look);
    return () => {
      gone = true;
      navigator.mediaDevices.removeEventListener?.("devicechange", look);
    };
  }, []);
  return present;
}

function problemOf(error: unknown) {
  const name = error instanceof DOMException ? error.name : "";
  if (name === "NotAllowedError" || name === "SecurityError")
    return "Il browser non può usare la webcam. Consentila dall’icona accanto all’indirizzo, poi ricarica la pagina.";
  if (name === "NotFoundError" || name === "OverconstrainedError")
    return "Nessuna webcam trovata. Collegala e riprova.";
  if (name === "NotReadableError")
    return "La webcam è occupata da un’altra app. Chiudila e riprova.";
  return "La webcam non risponde. Riprova o carica il file.";
}

/**
 * The folder of photocopies in one pass: frame, take, use, on to the next page or the next item.
 * Each photo goes up as soon as it is accepted, so closing the dialog never loses one.
 */
export function DeskCamera({
  open,
  onOpenChange,
  checklist,
  onPhoto,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  checklist: ChecklistItem[];
  onPhoto: (file: File, itemId: string | null) => void;
}) {
  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title="Fotografa i documenti"
      className="sm:max-w-2xl"
    >
      <Session checklist={checklist} onPhoto={onPhoto} onDone={() => onOpenChange(false)} />
    </Dialog>
  );
}

const isWaiting = (item: ChecklistItem) => item.status === "missing" || item.status === "rejected";

function Session({
  checklist,
  onPhoto,
  onDone,
}: {
  checklist: ChecklistItem[];
  onPhoto: (file: File, itemId: string | null) => void;
  onDone: () => void;
}) {
  const [itemId, setItemId] = useState(
    () => (checklist.find((item) => isWaiting(item) && item.required) ?? checklist[0])?.id ?? "",
  );
  const [cameras, setCameras] = useState<MediaDeviceInfo[]>([]);
  const [cameraId, setCameraId] = useState("");
  const [attempt, setAttempt] = useState(0);
  const [live, setLive] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [photo, setPhoto] = useState<{ blob: Blob; url: string } | null>(null);
  const [taken, setTaken] = useState<Record<string, number>>({});
  const video = useRef<HTMLVideoElement>(null);
  const shutter = useRef<HTMLButtonElement>(null);
  const accept = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    let stream: MediaStream | null = null;
    let gone = false;
    const start = async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          audio: false,
          video: {
            // Small print must stay legible: the most the camera gives, up to an A4 at 250 dpi.
            width: { ideal: 2560 },
            height: { ideal: 1920 },
            ...(cameraId ? { deviceId: { exact: cameraId } } : { facingMode: "environment" }),
          },
        });
        if (gone) return stream.getTracks().forEach((track) => track.stop());
        const element = video.current;
        if (!element) return;
        element.srcObject = stream;
        await element.play();
        setLive(true);
        setProblem(null);
        shutter.current?.focus();
        // Names are empty until the permission is given.
        const devices = await navigator.mediaDevices.enumerateDevices();
        if (!gone) setCameras(devices.filter((device) => device.kind === "videoinput"));
      } catch (error) {
        if (!gone) setProblem(problemOf(error));
      }
    };
    void start();
    return () => {
      gone = true;
      stream?.getTracks().forEach((track) => track.stop());
    };
  }, [cameraId, attempt]);

  const url = photo?.url;
  useEffect(() => {
    if (!url) return;
    accept.current?.focus();
    return () => URL.revokeObjectURL(url);
  }, [url]);

  const take = useCallback(() => {
    const element = video.current;
    if (!element?.videoWidth) return;
    const canvas = document.createElement("canvas");
    canvas.width = element.videoWidth;
    canvas.height = element.videoHeight;
    canvas.getContext("2d")?.drawImage(element, 0, 0);
    canvas.toBlob(
      (blob) => blob && setPhoto({ blob, url: URL.createObjectURL(blob) }),
      "image/jpeg",
      0.92,
    );
  }, []);

  const total = Object.values(taken).reduce((sum, count) => sum + count, 0);
  const item = checklist.find((entry) => entry.id === itemId);
  const pages = taken[itemId] ?? 0;
  const next = checklist.find(
    (entry) => entry.id !== itemId && isWaiting(entry) && entry.required && !taken[entry.id],
  );
  const again = () => {
    setPhoto(null);
    requestAnimationFrame(() => shutter.current?.focus());
  };

  return (
    <div className="grid gap-4">
      <Field label="Documento">
        {(p) => (
          <Select {...p} compact value={itemId} onChange={(event) => setItemId(event.target.value)}>
            {checklist.map((entry) => (
              <option key={entry.id} value={entry.id}>
                {withMember(entry)}
                {taken[entry.id] ? " ✓" : ""}
              </option>
            ))}
            <option value="">Lo abbino dopo</option>
          </Select>
        )}
      </Field>

      {problem ? (
        <Notice
          tone="warn"
          role="alert"
          action={
            <Button
              size="sm"
              variant="secondary"
              onClick={() => {
                setProblem(null);
                setLive(false);
                setAttempt((count) => count + 1);
              }}
            >
              Riprova
            </Button>
          }
        >
          {problem}
        </Notice>
      ) : (
        <div className="relative aspect-4/3 overflow-hidden rounded-md bg-sunk">
          {/* Not mirrored: a document read backwards cannot be framed. */}
          <video
            ref={video}
            playsInline
            muted
            aria-label="Immagine dalla webcam"
            className="size-full object-contain"
          />
          {photo && (
            // eslint-disable-next-line @next/next/no-img-element -- the photo just taken, in memory
            <img
              src={photo.url}
              alt="Foto appena scattata"
              className="absolute inset-0 size-full bg-sunk object-contain"
            />
          )}
          {!live && (
            <span className="absolute inset-0 grid place-items-center text-ink-3">
              <Spinner label="Avvio della webcam" />
            </span>
          )}
        </div>
      )}

      {cameras.length > 1 && (
        <Field label="Webcam">
          {(p) => (
            <Select
              {...p}
              compact
              value={cameraId}
              onChange={(event) => {
                setPhoto(null);
                setCameraId(event.target.value);
              }}
            >
              <option value="">Predefinita</option>
              {cameras.map((camera, index) => (
                <option key={camera.deviceId || index} value={camera.deviceId}>
                  {camera.label || `Webcam ${index + 1}`}
                </option>
              ))}
            </Select>
          )}
        </Field>
      )}

      <div className="flex flex-wrap items-center gap-2">
        <p role="status" className="min-w-0 flex-1 basis-40 text-sm text-ink-3">
          {photo
            ? "Si legge tutto?"
            : pages > 0
              ? `${pages === 1 ? "1 foto aggiunta" : `${pages} foto aggiunte`} a ${item?.title ?? "documenti da abbinare"}.`
              : total === 0
                ? "Un foglio per foto, ben illuminato."
                : ""}
        </p>
        {photo ? (
          <>
            <Button variant="secondary" onClick={again}>
              <RotateCcw className="size-4" aria-hidden />
              Rifai
            </Button>
            <Button
              ref={accept}
              onClick={() => {
                const name = `Foto allo sportello ${total + 1}.jpg`;
                onPhoto(new File([photo.blob], name, { type: "image/jpeg" }), itemId || null);
                setTaken((before) => ({ ...before, [itemId]: (before[itemId] ?? 0) + 1 }));
                again();
              }}
            >
              Usa la foto
            </Button>
          </>
        ) : (
          <>
            {pages > 0 && next ? (
              <Button
                variant="secondary"
                onClick={() => {
                  setItemId(next.id);
                  shutter.current?.focus();
                }}
                title={withMember(next)}
              >
                Prossimo documento
              </Button>
            ) : (
              total > 0 && (
                <Button variant="secondary" onClick={onDone}>
                  Fine
                </Button>
              )
            )}
            <Button ref={shutter} disabled={!live || problem !== null} onClick={take}>
              <Camera className="size-4" aria-hidden />
              {pages > 0 ? "Scatta un’altra pagina" : "Scatta"}
            </Button>
          </>
        )}
      </div>
    </div>
  );
}
