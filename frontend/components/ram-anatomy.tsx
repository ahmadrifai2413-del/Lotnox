'use client';

import { useState, type MouseEvent, type ReactNode } from 'react';
import { Icon } from './icons';

const parts = [
  { id: 'spreader', name: 'Penyebar panas', detail: 'Pelat aluminium opsional ini menyebarkan panas dari chip. Bantalan termal mengisi celah antara chip dan pelat.' },
  { id: 'dram', name: 'Chip DRAM', detail: 'Delapan chip menyimpan data sementara. Empat chip melayani setiap subkanal 32-bit pada modul ini.' },
  { id: 'pmic', name: 'Pengatur daya (PMIC)', detail: 'PMIC mengubah suplai daya dari motherboard menjadi tegangan yang dibutuhkan chip memori.' },
  { id: 'spd', name: 'SPD hub', detail: 'Menyimpan informasi kapasitas, kecepatan, dan pengaturan timing yang dibaca motherboard saat komputer menyala.' },
  { id: 'pcb', name: 'Papan sirkuit (PCB)', detail: 'Jalur tembaga pada papan menghubungkan chip DRAM, pengatur daya, dan konektor modul.' },
  { id: 'contacts', name: 'Konektor tepi', detail: 'Ada 288 kontak di dua sisi modul. Takik di tepi bawah menyelaraskan modul dengan slot DDR5.' },
] as const;

type PartId = (typeof parts)[number]['id'];

export function RamAnatomy({ children }: { children: ReactNode }) {
  const [exploded, setExploded] = useState(true);
  const [selected, setSelected] = useState<PartId>('dram');
  const active = parts.find((part) => part.id === selected) ?? parts[1];
  const visibleWhenAssembled = (part: PartId) => part === 'spreader' || part === 'contacts';

  function selectPart(part: PartId) {
    setSelected(part);
    if (!visibleWhenAssembled(part)) setExploded(true);
  }

  function toggleView() {
    if (exploded && !visibleWhenAssembled(selected)) setSelected('spreader');
    setExploded(!exploded);
  }

  function selectDiagramPart(event: MouseEvent<HTMLDivElement>) {
    if (!(event.target instanceof Element)) return;
    const hit = event.target.closest('[data-ram-part]')?.getAttribute('data-ram-part');
    const part = parts.find(({ id }) => id === hit);
    if (part) selectPart(part.id);
  }

  return (
    <div className="ram-workbench" data-view={exploded ? 'exploded' : 'assembled'} data-selection={selected}>
      <figure className="ram-figure iso" data-theme="light" aria-labelledby="ram-figure-label">
        <div className="ram-figure-top">
          <div className="ram-figure-title"><span className="mono">FIG. 02</span><span id="ram-figure-label">Modul DDR5 UDIMM</span></div>
          <button className="button button-outline ram-toggle" type="button" onClick={toggleView}>
            <Icon name="layers" />{exploded ? 'Rakit modul' : 'Bongkar modul'}
          </button>
        </div>
        <div className="ram-surface" onClick={selectDiagramPart}>{children}</div>
        <figcaption className="ram-caption mono">
          <span>PILIH KOMPONEN UNTUK MELIHAT FUNGSINYA</span>
          <span className="ram-view-status" role="status">{exploded ? 'TERURAI' : 'TERAKIT'}</span>
        </figcaption>
      </figure>
      <section className="ram-inspector" aria-labelledby="ram-parts-title">
        <h2 id="ram-parts-title">Komponen</h2>
        <ol className="ram-parts">
          {parts.map((part, index) => (
            <li key={part.id}>
              <button type="button" aria-pressed={part.id === selected} onClick={() => selectPart(part.id)}>
                <span className="ram-part-number mono" aria-hidden="true">{String(index + 1).padStart(2, '0')}</span>
                <span>{part.name}</span>
                <Icon name="arrow" />
              </button>
            </li>
          ))}
        </ol>
        <div className="ram-part-detail" aria-live="polite" aria-atomic="true">
          <h3>{active.name}</h3>
          <p>{active.detail}</p>
        </div>
      </section>
    </div>
  );
}
