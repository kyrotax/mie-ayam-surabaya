"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import { useLiveData } from "@/lib/public/LiveDataContext";
import { useCart, formatRp } from "@/lib/public/CartContext";
import ChatWidget from "@/components/public/ChatWidget";
import type { MenuItem } from "@/types/site";

type CategoryFilter = "all" | "mie" | "minum";

const STORY_TOKENS: Array<{ type: "text"; text: string } | { type: "pic"; src: string }> = [
  { type: "text", text: "Setiap pagi kami menggiling mie " },
  { type: "pic", src: "/images/galeri-warung/1.jpg" },
  { type: "text", text: " sendiri tanpa pengawet, merebus kuah sapi " },
  { type: "pic", src: "/images/mie-ayam-pangsit.png" },
  { type: "text", text: " perlahan, lalu menyajikannya hangat " },
  { type: "pic", src: "/images/mie-ayam-komplit.png" },
  { type: "text", text: " di Taman Pinang Indah." },
];

export default function HomePage() {
  const { siteData } = useLiveData();
  const { cart, changeQty } = useCart();
  const rootRef = useRef<HTMLDivElement | null>(null);
  const bowlRef = useRef<HTMLImageElement | null>(null);
  const galTrackRef = useRef<HTMLDivElement | null>(null);

  const [catFilter, setCatFilter] = useState<CategoryFilter>("all");
  const [previewSrc, setPreviewSrc] = useState<string>("/images/mie-ayam-komplit.png");
  const [swapping, setSwapping] = useState(false);
  const [reviewIdx, setReviewIdx] = useState(0);
  const [galSlide, setGalSlide] = useState(0);

  const allMenus = useMemo<Array<MenuItem & { catGroup: "mie" | "minum" }>>(() => {
    const mie = siteData.menuMakanan.map((m) => ({ ...m, catGroup: "mie" as const }));
    const minum = siteData.menuMinuman.map((m) => ({ ...m, catGroup: "minum" as const }));
    return [...mie, ...minum];
  }, [siteData.menuMakanan, siteData.menuMinuman]);

  const visibleMenus = useMemo(() => {
    if (catFilter === "all") return allMenus;
    return allMenus.filter((m) => m.catGroup === catFilter);
  }, [allMenus, catFilter]);

  const totalMenuCount = allMenus.length || 7;
  const minPrice = useMemo(() => {
    if (allMenus.length === 0) return 5000;
    return Math.min(...allMenus.map((m) => m.harga));
  }, [allMenus]);

  const minPriceLabel = minPrice >= 1000 ? `Rp${Math.round(minPrice / 1000)}rb` : formatRp(minPrice);

  // Scroll-reveal, count-up, and bowl scroll rotation
  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;

    const prefersReduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (prefersReduced) return;

    root.classList.add("js-anim");

    // Stagger children delays
    root.querySelectorAll<HTMLElement>("[data-stagger]").forEach((parent) => {
      Array.from(parent.children).forEach((child, idx) => {
        (child as HTMLElement).style.setProperty("--d", `${idx * 90}ms`);
      });
    });

    const countUp = (el: HTMLElement) => {
      if (el.dataset.counted === "1") return;
      el.dataset.counted = "1";
      const to = Number(el.dataset.n || 0);
      const from = Number(el.dataset.from || 0);
      const suffix = el.dataset.s || "";
      const t0 = performance.now();
      const dur = 1400;
      const tick = (now: number) => {
        const p = Math.min((now - t0) / dur, 1);
        const eased = 1 - Math.pow(1 - p, 3);
        el.textContent = `${Math.round(from + (to - from) * eased)}${suffix}`;
        if (p < 1) requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    };

    const io = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (!entry.isIntersecting) return;
          const target = entry.target as HTMLElement;
          target.classList.add("in");
          io.unobserve(target);
          target.querySelectorAll<HTMLElement>("[data-n]").forEach(countUp);
        });
      },
      { threshold: 0.05, rootMargin: "0px 0px -2% 0px" }
    );

    root.querySelectorAll("[data-r], #statement").forEach((el) => io.observe(el));

    // Smooth bowl rotation on scroll
    let ticking = false;
    const onScroll = () => {
      if (ticking) return;
      ticking = true;
      requestAnimationFrame(() => {
        const bowl = bowlRef.current;
        if (bowl) {
          const y = Math.min(window.scrollY, 900);
          bowl.style.setProperty("--rot", `${(y * 0.06).toFixed(2)}deg`);
          bowl.style.setProperty("--ty", `${(y * 0.12).toFixed(2)}px`);
        }
        ticking = false;
      });
    };
    window.addEventListener("scroll", onScroll, { passive: true });

    return () => {
      io.disconnect();
      window.removeEventListener("scroll", onScroll);
    };
  }, []);

  // Ensure menu rows are revealed whenever category filter or async menu data changes
  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    root.querySelectorAll<HTMLElement>(".menu__list li[data-r]").forEach((li, idx) => {
      li.style.setProperty("--d", `${Math.min(idx, 8) * 55}ms`);
      li.classList.add("in");
    });
  }, [catFilter, visibleMenus]);

  const handlePreview = (img: string) => {
    if (!img || img === previewSrc) return;
    setSwapping(true);
    window.setTimeout(() => {
      setPreviewSrc(img);
      setSwapping(false);
    }, 150);
  };

  // Pre-build story word spans with deterministic stagger indices
  const storyImages = siteData.storyImages || [
    "/images/galeri-warung/1.jpg",
    "/images/mie-ayam-pangsit.png",
    "/images/mie-ayam-komplit.png",
  ];
  const customStoryText = siteData.copy?.tentang?.p1;
  const activeStoryTokens: Array<{ type: "text"; text: string } | { type: "pic"; src: string }> =
    customStoryText &&
    customStoryText !==
      "Bagi kami, semangkuk mie yang enak kuncinya ada di kesegaran bahan. Setiap pagi kami membuat mie sendiri dari adonan segar tanpa bahan pengawet, sehingga tekstur kenyalnya pas, lembut di lidah, dan selalu fresh saat disajikan ke meja kamu."
      ? [
          { type: "text", text: `${customStoryText} ` },
          { type: "pic", src: storyImages[0] || "/images/galeri-warung/1.jpg" },
          ...(siteData.copy?.tentang?.p2
            ? [{ type: "text" as const, text: ` ${siteData.copy.tentang.p2}` }]
            : []),
        ]
      : STORY_TOKENS.map((tok, i) => {
          if (tok.type !== "pic") return tok;
          const picIdx = i === 1 ? 0 : i === 3 ? 1 : 2;
          return { type: "pic", src: storyImages[picIdx] || tok.src };
        });

  let wordIndex = 0;
  const renderedStory = activeStoryTokens.map((tok, tIdx) => {
    if (tok.type === "pic") {
      const idx = wordIndex++;
      return (
        <span
          key={`pic-${tIdx}`}
          className="pic wd"
          style={{ "--i": idx } as React.CSSProperties}
        >
          <img src={tok.src} alt="" width={120} height={60} />
        </span>
      );
    }
    return tok.text.split(/(\s+)/).map((part, pIdx) => {
      if (!part) return null;
      if (/^\s+$/.test(part)) return " ";
      const idx = wordIndex++;
      return (
        <span
          key={`w-${tIdx}-${pIdx}`}
          className="wd"
          style={{ "--i": idx } as React.CSSProperties}
        >
          {part}
        </span>
      );
    });
  });

  const reviews = siteData.testimoni;
  const activeReview = reviews[reviewIdx] || reviews[0];
  const goReview = (dir: number) => {
    if (reviews.length === 0) return;
    setReviewIdx((prev) => (prev + dir + reviews.length) % reviews.length);
  };

  const waDirectUrl = `https://wa.me/${siteData.kontak.wa}?text=${encodeURIComponent(
    `Halo ${siteData.brandName}, saya ingin memesan.`
  )}`;

  const igHighlightUrl =
    siteData.igHighlightUrl ||
    "https://www.instagram.com/stories/highlights/18547028014076242/";

  const gallerySlides = useMemo(() => {
    const fallback = [
      {
        src: "/images/galeri-warung/1.jpg",
        alt: "Gerai Mie Ayam Surabaya di Taman Pinang Indah",
        caption: "Suasana warung hangat",
      },
      {
        src: "/images/galeri-warung/3.jpg",
        alt: "Mie ayam komplit dengan bakso dan pangsit kuah",
        caption: "Komplit spesial",
      },
      {
        src: "/images/galeri-warung/2.png",
        alt: "Daftar harga dan jam buka di gerai",
        caption: "Daftar harga jelas",
      },
      {
        src: "/images/galeri-warung/4.jpg",
        alt: "Dua porsi mie ayam pangsit hangat di meja",
        caption: "Porsi hangat di meja",
      },
      {
        src: "/images/galeri-warung/5.jpg",
        alt: "Pelanggan menikmati mie ayam di warung",
        caption: "Ramai & nyaman",
      },
      {
        src: "/images/galeri-warung/6.jpg",
        alt: "Mie ayam bakso dengan Es Teler segar",
        caption: "Mie ayam & Es Teler",
      },
      {
        src: "/images/galeri-warung/7.jpg",
        alt: "Mie ayam dengan sambal dan Es Teh",
        caption: "Sajian lengkap",
      },
      {
        src: "/images/mie-ayam-bakso.png",
        alt: "Mie ayam bakso sapi kenyal",
        caption: "Bakso sapi kenyal",
      },
    ];
    const items = siteData.galeri.length > 0 ? siteData.galeri : fallback;
    const tileClasses = ["g1", "g2", "g3", "g4"];
    const slides: Array<Array<{ cls: string; src: string; alt: string; caption: string }>> = [];
    for (let i = 0; i < items.length; i += 4) {
      const chunk = items.slice(i, i + 4);
      while (chunk.length < 4 && fallback[chunk.length]) {
        chunk.push(fallback[(i + chunk.length) % fallback.length]);
      }
      slides.push(
        chunk.map((item, idx) => ({
          cls: tileClasses[idx],
          src: item.src,
          alt: item.alt,
          caption: item.caption || "Foto warung",
        }))
      );
    }
    return slides;
  }, [siteData.galeri]);

  const goGalSlide = (nextIdx: number) => {
    const total = gallerySlides.length;
    if (total === 0) return;
    const target = ((nextIdx % total) + total) % total;
    setGalSlide(target);
    const track = galTrackRef.current;
    if (track) {
      track.scrollTo({ left: target * track.clientWidth, behavior: "smooth" });
    }
  };

  const handleGalScroll = () => {
    const track = galTrackRef.current;
    if (!track || track.clientWidth === 0) return;
    const idx = Math.round(track.scrollLeft / track.clientWidth);
    if (idx !== galSlide && idx >= 0 && idx < gallerySlides.length) {
      setGalSlide(idx);
    }
  };

  const themeStyle = siteData.theme?.red
    ? ({
        "--red": siteData.theme.red,
        "--red-hot": siteData.theme.redHot || siteData.theme.red,
        "--maroon": siteData.theme.maroon || "#5a0a0e",
      } as React.CSSProperties)
    : undefined;

  const perkItems = siteData.perksSection?.items;
  const perksHeading = siteData.perksSection?.heading || "Kenapa memilih mie kami";
  const perksSubheading =
    siteData.perksSection?.subheading ||
    "Bahan segar, dapur terbuka yang bersih, dan harga yang ramah di kantong.";

  return (
    <div ref={rootRef} style={themeStyle}>
      {/* ── HERO ── */}
      <section className="hero">
        <h1 className="hero__word">
          <span>{siteData.heroVisual?.titleLine1 || "Mie"}</span>
          <span>{siteData.heroVisual?.titleLine2 || "Ayam"}</span>
        </h1>
        <div className="hero__visual">
          <div className="hero__glow" aria-hidden="true" />
          <img
            ref={bowlRef}
            className="hero__bowl"
            src={siteData.heroVisual?.bowlImage || "/images/mangkokmi.png"}
            alt="Semangkuk mie ayam dengan pangsit goreng, sawi, dan timun"
            width={640}
            height={640}
            fetchPriority="high"
          />
        </div>
        <div className="hero__sides">
          <p className="hero__l">
            <b>{siteData.heroVisual?.ratingScore || "5.0"}</b>{" "}
            <span className="hero__stars" aria-hidden="true">
              ★★★★★
            </span>
            <br />
            {siteData.heroVisual?.ratingLabel || "23 ulasan Google Maps"}
          </p>
          <p className={`hero__r ${siteData.statusBuka ? "" : "is-off"}`}>
            <b>{siteData.statusBuka ? "Buka" : "Tutup"}</b>
            <br />
            {siteData.statusBuka
              ? siteData.heroVisual?.hoursLabel || "Selasa–Minggu, 13.00–habis"
              : siteData.statusBukaNote || "Tutup sementara"}
          </p>
        </div>
        <div className="hero__foot">
          <p>
            {siteData.copy?.hero?.subteks ||
              "Mie ayam oriental khas Sidoarjo. Mie digiling segar tiap pagi, kuah kaldu sapi gurih murni."}
          </p>
          <div className="row-flex">
            <a className="pill pill--white" href="#menu">
              {siteData.copy?.hero?.ctaMenu || "Lihat menu"}
            </a>
            <a
              className="pill pill--ghost"
              href={waDirectUrl}
              target="_blank"
              rel="noopener noreferrer"
            >
              {siteData.copy?.hero?.ctaWa || "Pesan via WhatsApp"}
            </a>
          </div>
        </div>
      </section>

      {/* ── TENTANG ── */}
      <section className="sec story" id="tentang">
        <div className="wrap">
          <p className="story__text" id="statement">
            {renderedStory}
          </p>

          <dl className="nums" data-stagger>
            <div data-r="">
              <dt>
                <span data-n={siteData.tahunBerdiri || "2024"} data-from="2000">
                  {siteData.tahunBerdiri || "2024"}
                </span>
              </dt>
              <dd>Tahun berdiri</dd>
            </div>
            <div data-r="">
              <dt>
                <span data-n={String(totalMenuCount)}>{totalMenuCount}</span>
              </dt>
              <dd>Pilihan menu</dd>
            </div>
            <div data-r="">
              <dt>
                <span data-n="100" data-s="%">
                  100%
                </span>
              </dt>
              <dd>Halal dan segar</dd>
            </div>
            <div data-r="">
              <dt>{minPriceLabel}</dt>
              <dd>Harga termurah</dd>
            </div>
          </dl>
        </div>
      </section>

      {/* ── KEUNGGULAN ── */}
      <section className="sec perks" id="keunggulan">
        <div className="wrap perks__grid">
          <div className="perks__head" data-r="">
            <h2>{perksHeading}</h2>
            <p>{perksSubheading}</p>
          </div>

          <ul className="perks__list" data-stagger>
            <li data-r="">
              <span className="ic">
                <svg
                  viewBox="0 0 24 24"
                  width="26"
                  height="26"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.8"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <path d="M3 11h18a9 9 0 0 1-18 0z" />
                  <path d="M8 7c0-2 2-2 2-4M14 7c0-2 2-2 2-4" />
                </svg>
              </span>
              <h3>{perkItems?.[0]?.title || "Mie giling segar"}</h3>
              <p>{perkItems?.[0]?.description || "Dibuat sendiri setiap pagi tanpa pengawet, jadi kenyal alami."}</p>
            </li>

            <li data-r="">
              <span className="ic">
                <svg
                  viewBox="0 0 24 24"
                  width="26"
                  height="26"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.8"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <path d="M12 3s6 6.2 6 10.5a6 6 0 0 1-12 0C6 9.2 12 3 12 3z" />
                </svg>
              </span>
              <h3>{perkItems?.[1]?.title || "Kuah kaldu gurih"}</h3>
              <p>{perkItems?.[1]?.description || "Kaldu sapi murni dimasak perlahan bersama rempah."}</p>
            </li>

            <li data-r="">
              <span className="ic">
                <svg
                  viewBox="0 0 24 24"
                  width="26"
                  height="26"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.8"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <path d="M12 3l9 5-9 5-9-5z" />
                  <path d="M3 13l9 5 9-5" />
                </svg>
              </span>
              <h3>{perkItems?.[2]?.title || "Topping melimpah"}</h3>
              <p>{perkItems?.[2]?.description || "Ayam berbumbu rempah dengan cita rasa khas oriental."}</p>
            </li>

            <li data-r="">
              <span className="ic">
                <svg
                  viewBox="0 0 24 24"
                  width="26"
                  height="26"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.8"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <path d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z" />
                  <path d="M8.5 12l2.5 2.5 5-5" />
                </svg>
              </span>
              <h3>{perkItems?.[3]?.title || "Halal dan terjangkau"}</h3>
              <p>{perkItems?.[3]?.description || "Bahan terjamin halal, diolah di dapur terbuka. Mulai Rp5.000."}</p>
            </li>
          </ul>
        </div>
      </section>

      {/* ── MENU ── */}
      <section className="sec menu" id="menu">
        <div className="wrap">
          <div className="sh" data-r="">
            <h2>{siteData.copy?.menu?.heading || "Menu favorit"}</h2>
            <p>{siteData.copy?.menu?.subheading || "Dibuat segar tiap pagi. Tambahkan ke pesanan, lalu kirim lewat WhatsApp."}</p>
          </div>

          <div className="tabs" role="tablist" aria-label="Kategori menu" data-r="">
            <button
              type="button"
              className={`tab ${catFilter === "all" ? "on" : ""}`}
              role="tab"
              aria-selected={catFilter === "all"}
              onClick={() => setCatFilter("all")}
            >
              Semua
            </button>
            <button
              type="button"
              className={`tab ${catFilter === "mie" ? "on" : ""}`}
              role="tab"
              aria-selected={catFilter === "mie"}
              onClick={() => setCatFilter("mie")}
            >
              Mie ayam
            </button>
            <button
              type="button"
              className={`tab ${catFilter === "minum" ? "on" : ""}`}
              role="tab"
              aria-selected={catFilter === "minum"}
              onClick={() => setCatFilter("minum")}
            >
              Minuman
            </button>
          </div>

          <div className="menu__grid">
            <ul className="menu__list" data-stagger>
              {visibleMenus.map((item) => {
                const qty = cart[item.id] || 0;
                const available = item.isAvailable ?? true;
                return (
                  <li
                    key={item.id}
                    data-r=""
                    className={qty > 0 ? "is-in" : ""}
                    onMouseEnter={() => handlePreview(item.foto)}
                    onFocus={() => handlePreview(item.foto)}
                  >
                    <img
                      className="th"
                      src={item.foto}
                      alt=""
                      width={72}
                      height={72}
                      onError={(e) => {
                        e.currentTarget.src = "/images/mie-ayam-komplit.png";
                      }}
                    />
                    <div className="nm">
                      <h3>{item.nama}</h3>
                      {item.deskripsi && <small>{item.deskripsi}</small>}
                      {item.badge && available && <em>{item.badge}</em>}
                      {!available && <em className="is-off">Stok habis</em>}
                    </div>
                    <span className="price">{formatRp(item.harga)}</span>
                    <div className="add">
                      {qty > 0 ? (
                        <div className="step">
                          <button
                            type="button"
                            onClick={() => changeQty(item.id, -1)}
                            aria-label={`Kurangi ${item.nama}`}
                          >
                            −
                          </button>
                          <output aria-live="polite">{qty}</output>
                          <button
                            type="button"
                            onClick={() => changeQty(item.id, 1)}
                            aria-label={`Tambah ${item.nama}`}
                          >
                            +
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          className="addbtn"
                          disabled={!available}
                          onClick={() => changeQty(item.id, 1)}
                          aria-label={
                            available
                              ? `Tambah ${item.nama} ke pesanan`
                              : `${item.nama} stok habis`
                          }
                        >
                          {available ? "Tambah" : "Habis"}
                        </button>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>

            <div className="menu__pv" data-r="clip" aria-hidden="true">
              <img
                src={previewSrc}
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

      {/* ── GALERI ── */}
      <section className="gal" id="galeri" aria-label="Galeri foto warung">
        <div
          ref={galTrackRef}
          className="gal__track"
          onScroll={handleGalScroll}
          tabIndex={0}
          aria-label="Geser galeri foto warung"
        >
          {gallerySlides.map((slide, sIdx) => (
            <div key={sIdx} className="gal__slide">
              {slide.map((tile) => (
                <figure key={`${sIdx}-${tile.cls}`} className={tile.cls}>
                  <img
                    src={tile.src}
                    alt={tile.alt}
                    width={600}
                    height={480}
                    loading={sIdx === 0 ? "eager" : "lazy"}
                  />
                  <figcaption>{tile.caption}</figcaption>
                </figure>
              ))}
            </div>
          ))}
        </div>

        <div className="gal__ctl">
          <div className="gal__dots" role="tablist" aria-label="Halaman galeri">
            {gallerySlides.map((_, idx) => (
              <button
                key={idx}
                type="button"
                role="tab"
                aria-selected={galSlide === idx}
                aria-label={`Tampilkan galeri bagian ${idx + 1}`}
                className={`gal__dot ${galSlide === idx ? "on" : ""}`}
                onClick={() => goGalSlide(idx)}
              />
            ))}
            <span className="gal__count" aria-live="polite">
              {galSlide + 1} / {gallerySlides.length}
            </span>
          </div>

          <div className="row-flex">
            <button
              type="button"
              className="rnd rnd--sm"
              onClick={() => goGalSlide(galSlide - 1)}
              aria-label="Slide galeri sebelumnya"
            >
              ←
            </button>
            <button
              type="button"
              className="rnd rnd--sm"
              onClick={() => goGalSlide(galSlide + 1)}
              aria-label="Slide galeri berikutnya"
            >
              →
            </button>
          </div>
        </div>

        <div className="gal__actions">
          <a
            className="g5"
            data-r=""
            href={siteData.kontak.mapsLink}
            target="_blank"
            rel="noopener noreferrer"
          >
            <span>Lihat foto lainnya di Google Maps</span>
            <span className="g5__arrow" aria-hidden="true">↗</span>
          </a>

          <a
            className="g6"
            data-r=""
            href={igHighlightUrl}
            target="_blank"
            rel="noopener noreferrer"
          >
            <span className="g6__play" aria-hidden="true">▶</span>
            <span>
              <strong>Highlight Instagram “Shoot”</strong>
              <small>Tonton video & story {siteData.sosmed.ig}</small>
            </span>
            <span className="g5__arrow" aria-hidden="true">↗</span>
          </a>
        </div>
      </section>

      {/* ── CARA PESAN ── */}
      <section className="order" id="pesan">
        <a
          className="order__a order__wa"
          data-r="left"
          href={waDirectUrl}
          target="_blank"
          rel="noopener noreferrer"
        >
          <span className="order__tag">WhatsApp · {siteData.kontak.waDisplay}</span>
          <h2>{siteData.orderSection?.waTitle || "Makan di tempat atau bungkus"}</h2>
          <p>
            {siteData.orderSection?.waDesc ||
              "Chat WhatsApp, sebut menu dan jam datang. Pesananmu dibuat fresh dan siap saat kamu tiba tanpa antre lama."}
          </p>
          <span className="go">
            Pesan lewat WhatsApp <i aria-hidden="true">↗</i>
          </span>
        </a>

        <a
          className="order__a order__gf"
          data-r="right"
          href={
            siteData.kontak.gofoodUrl ||
            "https://gofood.co.id/surabaya/restaurant/mie-ayam-surabaya-taman-pinang-sidoarjo-26ae8787-58a9-4a86-bb97-cc99132ddb0e"
          }
          target="_blank"
          rel="noopener noreferrer"
        >
          <span className="order__tag">
            <img src="/images/gofood-icon.png" alt="" width={18} height={18} />
            <span>GoFood · Taman Pinang</span>
          </span>
          <h2>{siteData.orderSection?.gfTitle || "Diantar kurir ke rumah"}</h2>
          <p>
            {siteData.orderSection?.gfDesc ||
              "Cari Mie Ayam Surabaya, Taman Pinang di GoFood, lalu pantau pengantarannya real-time sampai depan rumah."}
          </p>
          <span className="go">
            Buka menu di GoFood <i aria-hidden="true">↗</i>
          </span>
        </a>
      </section>

      {/* ── ULASAN ── */}
      {reviews.length > 0 && activeReview && (
        <section className="sec rev" id="ulasan">
          <div className="wrap rev__grid">
            <div className="rev__side" data-r="left">
              <p className="rev__score">{siteData.heroVisual?.ratingScore || "5.0"}</p>
              <p className="stars" aria-hidden="true">
                ★★★★★
              </p>
              <p className="rev__src">{siteData.heroVisual?.ratingLabel || "23 ulasan di Google Maps"}</p>
              <div className="row-flex">
                <button
                  type="button"
                  className="rnd"
                  onClick={() => goReview(-1)}
                  aria-label="Ulasan sebelumnya"
                >
                  ←
                </button>
                <button
                  type="button"
                  className="rnd"
                  onClick={() => goReview(1)}
                  aria-label="Ulasan berikutnya"
                >
                  →
                </button>
                <span id="cnt" aria-live="polite">
                  {reviewIdx + 1}/{reviews.length}
                </span>
              </div>
            </div>

            <div className="rev__stage" data-r="" aria-live="polite">
              <blockquote key={reviewIdx}>
                <p>“{activeReview.teks}”</p>
                <footer>
                  {activeReview.nama}
                  <span>{activeReview.asal || "Ulasan Google Maps"}</span>
                </footer>
              </blockquote>
            </div>
          </div>
        </section>
      )}

      {/* ── LOKASI ── */}
      <section className="sec loc" id="lokasi">
        <div className="wrap">
          <div className="sh" data-r="">
            <h2>Mampir ke warung kami</h2>
            <p>{siteData.kontak.alamat}</p>
          </div>

          <div className="loc__grid">
            <div className="loc__info" data-stagger>
              <div className="card" data-r="">
                <h3>Jam operasional & layanan</h3>
                <ul className="hrs">
                  <li className="on">
                    <span>{siteData.lokasiSection?.openDaysLabel || "Selasa – Minggu"}</span>
                    <b>{siteData.lokasiSection?.openHoursLabel || "13.00 – habis"}</b>
                  </li>
                  <li>
                    <span>{siteData.lokasiSection?.closedDayLabel || "Senin"}</span>
                    <b className="off">Libur</b>
                  </li>
                </ul>
                <div className="svc-list">
                  {(
                    siteData.lokasiSection?.serviceTags || [
                      "Makan di tempat",
                      "Bungkus",
                      "GoFood",
                      "Parkir luas",
                    ]
                  ).map((tag, i) => (
                    <span key={i}>{tag}</span>
                  ))}
                </div>
                <p className="note">
                  Datang lebih awal atau pesan via WhatsApp untuk memastikan porsi masih tersedia.
                </p>
              </div>

              <div className="card" data-r="">
                <h3>Hubungi kami</h3>
                <a href={`tel:+${siteData.kontak.wa}`}>WhatsApp / Telp · {siteData.kontak.waDisplay}</a>
                <a
                  href={siteData.sosmed.igUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  Instagram {siteData.sosmed.ig}
                </a>
                <a
                  href={siteData.sosmed.tiktokUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  TikTok {siteData.sosmed.tiktok}
                </a>
                {siteData.kontak.gofoodUrl && (
                  <a
                    href={siteData.kontak.gofoodUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    GoFood · Mie Ayam Surabaya, Taman Pinang
                  </a>
                )}
              </div>

              <a
                className="pill pill--red"
                data-r=""
                href={siteData.kontak.mapsLink}
                target="_blank"
                rel="noopener noreferrer"
              >
                Buka petunjuk arah ↗
              </a>
            </div>

            <div className="loc__map" data-r="clip">
              <iframe
                title="Peta Mie Ayam Surabaya"
                referrerPolicy="no-referrer-when-downgrade"
                src={siteData.kontak.mapsEmbedUrl}
                width={640}
                height={440}
              />
            </div>
          </div>
        </div>
      </section>
      <ChatWidget />
    </div>
  );
}
