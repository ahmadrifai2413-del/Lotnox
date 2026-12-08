import type { Metadata } from 'next';
import { Brand } from '../../components/brand';
import { Icon } from '../../components/icons';
import { RamAnatomy } from '../../components/ram-anatomy';
import drawing from '../../assets/ram-art.json';
import './ram.css';

export const metadata: Metadata = {
  title: 'Anatomi RAM DDR5 — Lotnox',
  description: 'Bongkar ilustrasi interaktif modul RAM DDR5 dan kenali fungsi enam komponennya.',
};

const specifications = [
  { label: 'Kapasitas contoh', value: '16 GB' },
  { label: 'Lebar subkanal', value: '2 × 32 bit' },
  { label: 'Konektor', value: '288 kontak' },
];

export default function RamPage() {
  return (
    <div className="ram-page" lang="id">
      <a className="skip-link" href="#ram-main">Ke konten utama</a>
      <header className="ram-header page-width">
        <Brand label="Beranda Lotnox" />
        <a className="link-plain ram-back" href="/"><Icon name="arrow" /> Beranda</a>
      </header>
      <main id="ram-main" className="ram-main page-width">
        <div className="ram-intro">
          <h1>Anatomi RAM <span>DDR5</span></h1>
          <p>Bongkar satu modul memori desktop dan kenali fungsi tiap komponennya.</p>
        </div>
        <RamAnatomy>
          <svg className="iso-svg ram-art" viewBox={`0 0 ${drawing.width} ${drawing.height}`} role="img"
            aria-label="Ilustrasi isometrik modul DDR5 dengan penyebar panas, bantalan termal, delapan chip DRAM, PMIC, SPD hub, papan sirkuit, dan konektor tepi"
            dangerouslySetInnerHTML={{ __html: drawing.art }} />
        </RamAnatomy>
        <dl className="ram-specs">
          {specifications.map(({ label, value }) => <div key={label}><dt className="mono">{label}</dt><dd>{value}</dd></div>)}
        </dl>
        <footer className="ram-footer">
          <p>Ilustrasi modul desktop satu rank.</p>
          <a href="https://www.kingston.com/en/memory/ddr5-overview">Referensi DDR5 <Icon name="diagonal" /></a>
        </footer>
      </main>
    </div>
  );
}
