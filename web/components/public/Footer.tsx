"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useLiveData } from "@/lib/public/LiveDataContext";

export default function Footer() {
  const { siteData } = useLiveData();
  const wmRef = useRef<HTMLParagraphElement | null>(null);
  const [wmIn, setWmIn] = useState(false);

  useEffect(() => {
    const el = wmRef.current;
    if (!el) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      setWmIn(true);
      return;
    }
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setWmIn(true);
          io.disconnect();
        }
      },
      { threshold: 0.15 }
    );
    io.observe(el);
    return () => io.disconnect();
  }, []);

  const brandChars = siteData.brandName.split("");

  return (
    <footer className="foot" aria-label={`Footer ${siteData.brandName}`}>
      <div className="wrap foot__grid">
        <div>
          <Link className="logo" href="/#top">
            <img
              className="logo__img"
              src="/images/logo-umkm.jpg"
              alt=""
              width={44}
              height={44}
            />
            <span>{siteData.brandName}</span>
          </Link>
          <p>
            Mie kenyal buatan sendiri setiap pagi dengan kuah kaldu sapi gurih dan topping ayam melimpah.
          </p>
          <p className="dim" style={{ fontSize: "0.86rem", marginTop: "0.65rem" }}>
            {siteData.kontak.alamat}
          </p>
        </div>

        <div>
          <h4>Navigasi</h4>
          <Link href="/#tentang">Tentang</Link>
          <Link href="/#menu">Menu</Link>
          <Link href="/#galeri">Galeri</Link>
          <Link href="/#pesan">Cara pesan</Link>
          <Link href="/#lokasi">Lokasi</Link>
        </div>

        <div>
          <h4>Jam buka & kontak</h4>
          <p>
            <b>Selasa – Minggu</b>
            <br />
            13.00 – habis
            <br />
            <span className="dim">Senin libur</span>
          </p>
          <div style={{ marginTop: "0.85rem" }}>
            <a href={`tel:+${siteData.kontak.wa}`}>{siteData.kontak.waDisplay}</a>
            <a href={siteData.sosmed.igUrl} target="_blank" rel="noopener noreferrer">
              Instagram {siteData.sosmed.ig}
            </a>
            <a href={siteData.sosmed.tiktokUrl} target="_blank" rel="noopener noreferrer">
              TikTok {siteData.sosmed.tiktok}
            </a>
          </div>
        </div>
      </div>

      <p
        ref={wmRef}
        id="wm"
        className={`wm ${wmIn ? "in" : ""}`}
        aria-hidden="true"
      >
        {brandChars.map((ch, idx) => (
          <span
            key={idx}
            className="ch"
            style={{ "--i": idx } as React.CSSProperties}
          >
            {ch === " " ? "\u00A0" : ch}
          </span>
        ))}
      </p>

      <div className="wrap copy">
        <span>© {new Date().getFullYear()} {siteData.brandName}. Hak cipta dilindungi.</span>
        <Link href="/admin/login">Portal Admin</Link>
      </div>
    </footer>
  );
}
