"use client";

import { useState } from "react";
import { useLiveData } from "@/lib/public/LiveDataContext";
import { useCart, formatRp } from "@/lib/public/CartContext";

export interface MenuItemProps {
  id: number | string;
  name: string;
  description?: string | null;
  price: number;
  imageUrl?: string | null;
  isAvailable: boolean;
  isFeatured?: boolean;
  badge?: string | null;
}

export interface CategoryProps {
  id: number;
  name: string;
  slug: string;
  items: MenuItemProps[];
}

const LEGACY_IMAGE_MAP: Record<string, string> = {
  "/images/menu/mie-komplit.png": "/images/mie-ayam-komplit.png",
  "/images/menu/mie-ayam.png": "/images/mie-ayam.png",
  "/images/menu/mie-bakso.png": "/images/mie-ayam-bakso.png",
  "/images/menu/mie-pangsit.png": "/images/mie-ayam-pangsit.png",
  "/images/menu/kuah-kaldu.png": "/images/mie-ayam-bakso.png",
  "/images/menu/es-teh.jpg": "/images/es-teh.png",
  "/images/menu/teh-hangat.jpg": "/images/teh-hangat.jpg",
  "/images/menu/es-teler.jpg": "/images/es-teler.png",
};

function resolveMenuImage(imageUrl?: string | null): string {
  if (!imageUrl) return "/images/mie-ayam-komplit.png";
  if (LEGACY_IMAGE_MAP[imageUrl]) return LEGACY_IMAGE_MAP[imageUrl];
  if (
    imageUrl.startsWith("http://") ||
    imageUrl.startsWith("https://") ||
    imageUrl.startsWith("data:") ||
    imageUrl.startsWith("/images/")
  ) {
    return imageUrl;
  }
  return `/api/storage/${imageUrl.replace(/^\/+/, "")}`;
}

export default function MenuBoard({ categories }: { categories: CategoryProps[] }) {
  const { siteData } = useLiveData();
  const { cart, changeQty } = useCart();

  const displayCategories: CategoryProps[] =
    categories && categories.length > 0
      ? categories
      : [
          {
            id: 1,
            name: "Mie Ayam",
            slug: "makanan",
            items: siteData.menuMakanan.map((m) => ({
              id: m.id,
              name: m.nama,
              description: m.deskripsi,
              price: m.harga,
              imageUrl: m.foto,
              isAvailable: m.isAvailable ?? true,
              badge: m.badge,
            })),
          },
          {
            id: 2,
            name: "Minuman",
            slug: "minuman",
            items: siteData.menuMinuman.map((m) => ({
              id: m.id,
              name: m.nama,
              description: m.deskripsi,
              price: m.harga,
              imageUrl: m.foto,
              isAvailable: m.isAvailable ?? true,
              badge: m.badge,
            })),
          },
        ];

  const allFlat = displayCategories.flatMap((c) => c.items);
  const [activeTab, setActiveTab] = useState<string>("all");
  const [previewImg, setPreviewImg] = useState<string>(
    resolveMenuImage(allFlat[0]?.imageUrl)
  );
  const [swapping, setSwapping] = useState(false);

  const visibleItems =
    activeTab === "all"
      ? allFlat
      : displayCategories.find((c) => c.slug === activeTab)?.items || allFlat;

  const handlePreview = (imgUrl?: string | null) => {
    const resolved = resolveMenuImage(imgUrl);
    if (resolved === previewImg) return;
    setSwapping(true);
    window.setTimeout(() => {
      setPreviewImg(resolved);
      setSwapping(false);
    }, 150);
  };

  if (allFlat.length === 0) {
    return (
      <div className="card" style={{ textAlign: "center" }}>
        <h3>Menu sedang diperbarui</h3>
        <p className="note" style={{ marginBottom: "1.25rem" }}>
          Hubungi kami lewat WhatsApp untuk menanyakan menu yang tersedia hari ini.
        </p>
        <a
          className="pill pill--red"
          href={`https://wa.me/${siteData.kontak.wa}?text=${encodeURIComponent(
            `Halo ${siteData.brandName}, saya ingin tanya menu hari ini.`
          )}`}
          target="_blank"
          rel="noopener noreferrer"
        >
          Chat WhatsApp
        </a>
      </div>
    );
  }

  return (
    <section className="sec menu">
      <div className="wrap">
        <div className="tabs" role="tablist" aria-label="Kategori menu">
          <button
            type="button"
            className={`tab ${activeTab === "all" ? "on" : ""}`}
            role="tab"
            aria-selected={activeTab === "all"}
            onClick={() => setActiveTab("all")}
          >
            Semua
          </button>
          {displayCategories.map((cat) => (
            <button
              key={cat.slug}
              type="button"
              className={`tab ${activeTab === cat.slug ? "on" : ""}`}
              role="tab"
              aria-selected={activeTab === cat.slug}
              onClick={() => setActiveTab(cat.slug)}
            >
              {cat.name}
            </button>
          ))}
        </div>

        <div className="menu__grid">
          <ul className="menu__list">
            {visibleItems.map((item) => {
              const idStr = String(item.id);
              const qty = cart[idStr] || 0;
              const imgSrc = resolveMenuImage(item.imageUrl);

              return (
                <li
                  key={idStr}
                  className={qty > 0 ? "is-in" : ""}
                  onMouseEnter={() => handlePreview(imgSrc)}
                  onFocus={() => handlePreview(imgSrc)}
                >
                  <img
                    className="th"
                    src={imgSrc}
                    alt=""
                    width={72}
                    height={72}
                    onError={(e) => {
                      e.currentTarget.src = "/images/mie-ayam-komplit.png";
                    }}
                  />
                  <div className="nm">
                    <h3>{item.name}</h3>
                    {item.description && <small>{item.description}</small>}
                    {item.badge && item.isAvailable && <em>{item.badge}</em>}
                    {!item.isAvailable && <em className="is-off">Stok habis</em>}
                  </div>
                  <span className="price">{formatRp(item.price)}</span>
                  <div className="add">
                    {qty > 0 ? (
                      <div className="step">
                        <button
                          type="button"
                          onClick={() => changeQty(idStr, -1)}
                          aria-label={`Kurangi ${item.name}`}
                        >
                          −
                        </button>
                        <output aria-live="polite">{qty}</output>
                        <button
                          type="button"
                          onClick={() => changeQty(idStr, 1)}
                          aria-label={`Tambah ${item.name}`}
                        >
                          +
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        className="addbtn"
                        disabled={!item.isAvailable}
                        onClick={() => changeQty(idStr, 1)}
                        aria-label={
                          item.isAvailable
                            ? `Tambah ${item.name} ke pesanan`
                            : `${item.name} stok habis`
                        }
                      >
                        {item.isAvailable ? "Tambah" : "Habis"}
                      </button>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>

          <div className="menu__pv" aria-hidden="true">
            <img
              src={previewImg}
              alt=""
              width={480}
              height={600}
              className={swapping ? "swap" : ""}
              onError={(e) => {
                e.currentTarget.src = "/images/mie-ayam-komplit.png";
              }}
            />
          </div>
        </div>
      </div>
    </section>
  );
}
