"use client";

import { useState, useEffect } from "react";
import Link from "next/link";
import { Menu, X } from "lucide-react";

const NAV_LINKS = [
  { href: "/#tentang", label: "Tentang" },
  { href: "/#menu", label: "Menu" },
  { href: "/#galeri", label: "Galeri" },
  { href: "/#pesan", label: "Cara pesan" },
  { href: "/#lokasi", label: "Lokasi" },
];

export default function Navbar() {
  const [mobileOpen, setMobileOpen] = useState(false);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && mobileOpen) setMobileOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [mobileOpen]);

  return (
    <>
      <header className="bar">
        <Link className="logo" href="/#top" aria-label="Beranda Mie Ayam Surabaya">
          <img
            className="logo__img"
            src="/images/logo-umkm.jpg"
            alt=""
            width={40}
            height={40}
          />
          <span>Mie Ayam Surabaya</span>
        </Link>

        <nav aria-label="Menu utama">
          {NAV_LINKS.map((item) => (
            <Link key={item.href} href={item.href}>
              {item.label}
            </Link>
          ))}
        </nav>

        <div className="bar__actions">
          <Link className="pill pill--red" href="/#menu">
            Pesan sekarang
          </Link>
          <button
            type="button"
            className="bar__burger"
            aria-label={mobileOpen ? "Tutup menu navigasi" : "Buka menu navigasi"}
            aria-expanded={mobileOpen}
            onClick={() => setMobileOpen((v) => !v)}
          >
            {mobileOpen ? <X className="w-5 h-5" aria-hidden="true" /> : <Menu className="w-5 h-5" aria-hidden="true" />}
          </button>
        </div>
      </header>

      {mobileOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Menu navigasi mobile"
          className="bar__drawer"
        >
          <nav aria-label="Navigasi mobile">
            {NAV_LINKS.map((item) => (
              <Link
                key={item.href}
                href={item.href}
                onClick={() => setMobileOpen(false)}
              >
                {item.label}
              </Link>
            ))}
            <Link href="/menu" onClick={() => setMobileOpen(false)}>
              Daftar menu lengkap
            </Link>
            <Link href="/tentang" onClick={() => setMobileOpen(false)}>
              Cerita warung
            </Link>
            <Link href="/lokasi" onClick={() => setMobileOpen(false)}>
              Peta & jam buka
            </Link>
            <div style={{ paddingTop: "0.5rem" }}>
              <Link
                className="pill pill--red"
                style={{ width: "100%" }}
                href="/#menu"
                onClick={() => setMobileOpen(false)}
              >
                Pesan sekarang
              </Link>
            </div>
          </nav>
        </div>
      )}
    </>
  );
}
