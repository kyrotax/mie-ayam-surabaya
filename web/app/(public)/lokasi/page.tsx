import type { Metadata } from "next";
import { siteConfig } from "@/data/site.config";

export const revalidate = 60;

export const metadata: Metadata = {
  title: "Lokasi & Jam Buka",
  description:
    "Lokasi warung Mie Ayam Surabaya di kawasan Taman Pinang Indah, Sidoarjo. Petunjuk arah Google Maps dan pemesanan via WhatsApp.",
};

export default function LokasiPage() {
  return (
    <>
      <section className="subhero">
        <div className="wrap">
          <h1>Mampir ke warung kami</h1>
          <p>{siteConfig.kontak.alamat}</p>
        </div>
      </section>

      <section className="sec loc">
        <div className="wrap">
          <div className="loc__grid">
            <div className="loc__info">
              <div className="card">
                <h3>Jam operasional & layanan</h3>
                <ul className="hrs">
                  <li className="on">
                    <span>Selasa – Minggu</span>
                    <b>13.00 – habis</b>
                  </li>
                  <li>
                    <span>Senin</span>
                    <b className="off">Libur</b>
                  </li>
                </ul>
                <div className="svc-list">
                  <span>Makan di tempat</span>
                  <span>Bungkus</span>
                  <span>GoFood</span>
                  <span>Parkir luas</span>
                </div>
                <p className="note">
                  Datang lebih awal atau pesan via WhatsApp untuk memastikan porsi masih tersedia.
                </p>
              </div>

              <div className="card">
                <h3>Hubungi kami</h3>
                <a href={`tel:+${siteConfig.kontak.wa}`}>WhatsApp / Telp · {siteConfig.kontak.waDisplay}</a>
                <a href={siteConfig.sosmed.igUrl} target="_blank" rel="noopener noreferrer">
                  Instagram {siteConfig.sosmed.ig}
                </a>
                <a href={siteConfig.sosmed.tiktokUrl} target="_blank" rel="noopener noreferrer">
                  TikTok {siteConfig.sosmed.tiktok}
                </a>
                {siteConfig.kontak.gofoodUrl && (
                  <a href={siteConfig.kontak.gofoodUrl} target="_blank" rel="noopener noreferrer">
                    GoFood · Mie Ayam Surabaya, Taman Pinang
                  </a>
                )}
              </div>

              <a
                className="pill pill--red"
                href={siteConfig.kontak.mapsLink}
                target="_blank"
                rel="noopener noreferrer"
              >
                Buka petunjuk arah ↗
              </a>
            </div>

            <div className="loc__map">
              <iframe
                title="Peta Lokasi Mie Ayam Surabaya di Taman Pinang Indah Sidoarjo"
                src={siteConfig.kontak.mapsEmbedUrl}
                width={640}
                height={460}
                loading="lazy"
                referrerPolicy="no-referrer-when-downgrade"
              />
            </div>
          </div>
        </div>
      </section>
    </>
  );
}
