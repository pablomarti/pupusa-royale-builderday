"use client";

import { useEffect, useState } from "react";
import QRCode from "qrcode";
import { playerJoinUrl } from "./model";
import styles from "./projector.module.css";

export function JoinCode({ roomId }: { roomId: string }) {
  const [link, setLink] = useState("");
  const [image, setImage] = useState("");
  const [qrFailed, setQrFailed] = useState(false);
  useEffect(() => {
    let active = true;
    // Tokens, the projector path and arbitrary incoming queries are never copied.
    const href = playerJoinUrl(window.location.origin, roomId);
    void QRCode.toDataURL(href, { width: 256, margin: 4, errorCorrectionLevel: "M", color: { dark: "#211E1B", light: "#FFFFFF" } })
      .then(data => { if (active) { setLink(href); setImage(data); } })
      .catch(() => { if (active) { setLink(href); setQrFailed(true); } });
    return () => { active = false; };
  }, [roomId]);
  return <aside className={styles.join} aria-label="Entrá desde tu teléfono">
    <h2>Entrá al comal</h2>
    <p>Escaneá el código.<br />Poné tu nombre y elegí en secreto.</p>
    <div className={styles.qr}>{image
      // A locally generated data URL; next/image optimization is unnecessary.
      // eslint-disable-next-line @next/next/no-img-element
      ? <img src={image} width={256} height={256} alt="Código QR para entrar a esta sala" />
      : <span>{qrFailed ? "Usá el enlace para entrar" : "Preparando código…"}</span>}</div>
    {link ? <a href={link} className={styles.joinUrl}>{link}</a> : <p>Preparando enlace…</p>}
    <p>Jugá en tu teléfono.<br />Aquí miramos la venta.</p>
  </aside>;
}
