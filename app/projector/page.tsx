import type { Metadata } from "next";
import Link from "next/link";
import { Projector } from "@/src/features/projector/Projector";

export const metadata: Metadata = {
  title: "La sala en vivo | Pupusa Royale",
  description: "Mirá la venta, escaneá el código y entrá al comal desde tu teléfono. Elegí en secreto y ganate la corona.",
};

export default async function ProjectorPage({ searchParams }: { searchParams: Promise<{ room?: string | string[] }> }) {
  const { room } = await searchParams;
  const roomId = typeof room === "string" ? room : undefined;
  if (roomId !== undefined && !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(roomId)) {
    return <main><h1>No encontramos esa sala</h1><p>Revisá el enlace y probá de nuevo.</p><Link href="/">Volvé al inicio</Link></main>;
  }
  return <Projector key={roomId} roomId={roomId} />;
}
