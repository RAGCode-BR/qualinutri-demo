import { Camera } from "lucide-react";
import { useEffect, useRef, useState } from "react";

function cameraError(error: unknown) {
  const name = error instanceof Error ? error.name : "";
  if (name === "NotAllowedError") return "A câmera está bloqueada. Libere o uso da câmera para este endereço no navegador e tente de novo.";
  if (name === "NotFoundError" || name === "OverconstrainedError") return "Nenhuma câmera foi encontrada neste aparelho.";
  return "Não foi possível abrir a câmera. Veja se outro programa está usando e tente de novo.";
}

/** Câmera do computador ou do celular. Desliga ao capturar, cancelar ou sair da aba. */
export function WebcamCapture({ onShot, onClose }: { onShot: (file: File) => void; onClose: () => void }) {
  const video = useRef<HTMLVideoElement>(null);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    let stream: MediaStream | null = null;
    const stop = () => stream?.getTracks().forEach((track) => track.stop());
    // Fora de um endereço seguro (https) o navegador nem oferece a câmera.
    if (!navigator.mediaDevices?.getUserMedia) { setError("Este navegador não libera a câmera neste endereço. Use o botão Arquivo."); return; }
    // No celular, a câmera de trás; o computador usa a que tiver.
    navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment", width: { ideal: 1920 } }, audio: false }).then((opened) => {
      stream = opened;
      if (!active || !video.current) return stop();
      video.current.srcObject = opened;
    }).catch((failure: unknown) => { if (active) setError(cameraError(failure)); });
    return () => { active = false; stop(); };
  }, []);

  function capture() {
    const source = video.current;
    if (!source?.videoWidth) return;
    const canvas = document.createElement("canvas");
    canvas.width = source.videoWidth;
    canvas.height = source.videoHeight;
    canvas.getContext("2d")?.drawImage(source, 0, 0);
    canvas.toBlob((blob) => {
      if (!blob) return setError("Não foi possível capturar a imagem. Tente de novo.");
      onShot(new File([blob], `webcam-${new Date().toLocaleString("sv-SE").replace(/\D+/g, "-")}.jpg`, { type: "image/jpeg" }));
    }, "image/jpeg", 0.92);
  }

  return <div className="file-preview">
    <div className="file-stage">
      {error ? <p className="auth-error" role="alert">{error}</p> : <video ref={video} autoPlay playsInline muted aria-label="Imagem da câmera" onLoadedData={() => setReady(true)} />}
    </div>
    <div className="file-preview-foot">
      <span className="cell-sub">{error ? "" : ready ? "Enquadre e clique em Capturar." : "Abrindo a câmera… O navegador pode pedir permissão."}</span>
      <span className="file-preview-actions">
        <button type="button" className="row-button" onClick={onClose}>Fechar câmera</button>
        {!error && <button type="button" className="row-button is-primary" disabled={!ready} onClick={capture}><Camera size={14} aria-hidden="true" />&nbsp;Capturar</button>}
      </span>
    </div>
  </div>;
}
