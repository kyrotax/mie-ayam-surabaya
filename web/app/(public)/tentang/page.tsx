import type { Metadata } from "next";
import Link from "next/link";

export const revalidate = 60;

export const metadata: Metadata = {
  title: "Tentang Kami",
  description:
    "Cerita di balik Mie Ayam Surabaya di Sidoarjo: mie kenyal buatan sendiri setiap pagi, kuah kaldu sapi hangat, dan bumbu ayam oriental.",
};

export default function TentangPage() {
  return (
    <>
      <section className="subhero">
        <div className="wrap">
          <h1>Cerita di balik semangkuk mie</h1>
          <p>
            Kisah sederhana menyajikan mie ayam oriental kenyal, gurih, dan hangat untuk warga Sidoarjo dan sekitarnya.
          </p>
        </div>
      </section>

      <section className="sec">
        <div className="wrap">
          <p className="story__text">
            Setiap pagi kami menggiling mie{" "}
            <span className="pic">
              <img src="/images/galeri-warung/1.jpg" alt="" width={120} height={60} />
            </span>{" "}
            sendiri tanpa pengawet, merebus kuah sapi{" "}
            <span className="pic">
              <img src="/images/mie-ayam-pangsit.png" alt="" width={120} height={60} />
            </span>{" "}
            perlahan, lalu menyajikannya hangat{" "}
            <span className="pic">
              <img src="/images/mie-ayam-komplit.png" alt="" width={120} height={60} />
            </span>{" "}
            di Taman Pinang Indah.
          </p>

          <dl className="nums">
            <div>
              <dt>2024</dt>
              <dd>Tahun berdiri</dd>
            </div>
            <div>
              <dt>7</dt>
              <dd>Pilihan menu</dd>
            </div>
            <div>
              <dt>100%</dt>
              <dd>Halal dan segar</dd>
            </div>
            <div>
              <dt>Rp5rb</dt>
              <dd>Harga termurah</dd>
            </div>
          </dl>
        </div>
      </section>

      <section className="sec perks">
        <div className="wrap perks__grid">
          <div className="perks__head">
            <h2>Tiga pegangan dapur kami</h2>
            <p>
              Warung kami di Taman Pinang Indah buka Selasa sampai Minggu mulai 13.00 hingga habis.
            </p>
            <div className="row-flex" style={{ marginTop: "1.75rem" }}>
              <Link className="pill pill--red" href="/#menu">
                Lihat menu
              </Link>
              <a
                className="pill pill--line"
                href="https://wa.me/6282319195854"
                target="_blank"
                rel="noopener noreferrer"
              >
                Chat WhatsApp
              </a>
            </div>
          </div>

          <ul className="perks__list">
            <li>
              <h3>Rasa oriental pas</h3>
              <p>Perpaduan bumbu gurih manis dengan mie kenyal alami dan kuah kaldu sapi harum.</p>
            </li>
            <li>
              <h3>Fresh setiap pagi</h3>
              <p>Adonan mie dibuat baru setiap hari tanpa pengawet dengan bahan pilihan segar.</p>
            </li>
            <li>
              <h3>Dapur terbuka bersih</h3>
              <p>Semua proses memasak terjamin halal, higienis, dan bisa dilihat langsung di gerai.</p>
            </li>
            <li>
              <h3>Porsi memuaskan</h3>
              <p>Porsi pas yang mengenyangkan dengan harga mulai Rp5.000 untuk minuman dan Rp20.000 untuk mie.</p>
            </li>
          </ul>
        </div>
      </section>
    </>
  );
}
