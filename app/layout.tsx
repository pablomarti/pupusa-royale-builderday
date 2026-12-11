import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Pupusa Royale | La corona se gana en el comal",
  description: "Tu pupusería, tus decisiones. Elegí en secreto, leé a tus rivales y descubrí quién se lleva la corona en Pupusa Royale.",
  openGraph: {
    title: "Pupusa Royale | La corona se gana en el comal",
    description: "Elegí en secreto, leé a tus rivales y ganate la corona del comal.",
    locale: "es_SV",
    type: "website",
    siteName: "Pupusa Royale",
  },
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="es-SV"><body>{children}</body></html>;
}
