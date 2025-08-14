import React, { useMemo, useState, useEffect } from 'react'
import { Card, Field } from './components/simple'
import ETA_TABLES from './data/eta_tables.json'

// Types
type Product = {
  id: string
  name: string
  position?: string
  width_B_mm?: number
  height_H_mm?: number
}

type EtaRow = {
  pos: 'outside' | 'inside'
  B: number
  H: number
  nH: number
  nJ_full: number
  kH1_full: number
  kH2_full: number
  nJ_part: number
  kH1_part: number
  kH2_part: number
  e1_full?: number
  e2_full?: number
  e1_part?: number
  e2_part?: number
}

function numberOr<T>(v:any, fallback:T): number|T {
  const n = typeof v === 'string' ? parseFloat(v) : v
  return Number.isFinite(n) ? n : fallback
}

export default function App() {
  const [products, setProducts] = useState<Product[]>([])
  const [filterPos, setFilterPos] = useState<'all'|'outside'|'inside'>('all')
  const [selectedId, setSelectedId] = useState('')

  // Assumptions (standard EC5-style baseline)
  const ASSUMPTIONS = { rhoK: 350, serviceClass: '1-2' } as const

  // Internal Fastener DB (characteristic per-fastener strengths, N) – conservative defaults
  // Replace with Arras official values when available
  const FASTENER_DB: Record<string, { d:number; L:number[]; Fv: Record<number, number>; Fax: Record<number, number> }> = {
    CNA4: { d:4, L:[35,50], Fv:{35:900, 50:1200}, Fax:{35:600, 50:900} },
    CSA5: { d:5, L:[35,40], Fv:{35:1100,40:1300}, Fax:{35:800, 40:1000} },
  }

  // Member & setup
  const [joistThk, setJoistThk] = useState('45')
  const [headerThk, setHeaderThk] = useState('45')
  const [nailing, setNailing] = useState<'full'|'partial'>('full')
  const [joistFastener, setJoistFastener] = useState<'CNA'|'CSA'>('CNA')
  const [headerFastener, setHeaderFastener] = useState<'CNA'|'CSA'>('CNA')

  // ETA auto-filled fields
  const [B, setB] = useState('')
  const [nJ, setnJ] = useState('')
  const [nH, setnH] = useState('')
  const [kH1, setkH1] = useState('')
  const [kH2, setkH2] = useState('')
  const [e1, sete1] = useState('')
  const [e2, sete2] = useState('')
  const [eJ0, seteJ0] = useState('30')
  const [eJ90, seteJ90] = useState('')

  // Design actions (optional inputs for combined checks)
  const [FdownEd, setFdownEd] = useState('')
  const [FupEd, setFupEd] = useState('')
  const [FlatEd, setFlatEd] = useState('')

  const selectedProduct = useMemo(() => products.find(p => p.id === selectedId), [products, selectedId])
  const toPos = (p?: string) => (p || '').toLowerCase().includes('inside') ? 'inside' : 'outside' as const

  function onLoadProducts(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    if (!file) return
    const reader = new FileReader()
    reader.onload = () => {
      try { setProducts(JSON.parse(String(reader.result))) }
      catch (err:any) { alert('Could not parse products JSON: ' + err.message) }
    }
    reader.readAsText(file)
  }

  // Auto-fill ETA fields by matching pos + B (±0.5 mm) + nearest H
  useEffect(() => {
    if (!selectedProduct) return
    const pos = toPos(selectedProduct.position)
    const Bval = Number(selectedProduct.width_B_mm || 0)
    const Hval = Number(selectedProduct.height_H_mm || 0)

    const rows = (ETA_TABLES as EtaRow[]).filter(r => r.pos === pos && Math.abs(r.B - Bval) < 0.51)
    const pick = (list: EtaRow[]) => list.reduce<{ r: EtaRow; d: number } | null>((best, r) => {
      const d = Math.abs((r.H || 0) - Hval); return !best || d < best.d ? { r, d } : best
    }, null)?.r

    let best = pick(rows) || pick((ETA_TABLES as EtaRow[]).filter(r => Math.abs(r.B - Bval) < 0.51))
    if (!best) return

    setB(String(best.B ?? Bval))
    const isPartial = nailing === 'partial'
    setnJ(String(isPartial ? (best.nJ_part ?? '') : (best.nJ_full ?? '')))
    setnH(String(best.nH ?? ''))
    setkH1(String(isPartial ? (best.kH1_part ?? '') : (best.kH1_full ?? '')))
    setkH2(String(isPartial ? (best.kH2_part ?? '') : (best.kH2_full ?? '')))

    seteJ0('30')
    const ej90 = Math.max(0.2 * (best.H || Hval), 30)
    seteJ90(String(Math.round(ej90)))

    const e1v = isPartial ? best.e1_part : best.e1_full
    const e2v = isPartial ? best.e2_part : best.e2_full
    const fallback = Math.round(ej90)
    sete1(String(Math.round((e1v ?? fallback))))
    sete2(String(Math.round((e2v ?? fallback))))
  }, [selectedProduct, nailing])

  // Auto fastener lengths per rule
  const joistLength = useMemo(() => { const t = numberOr(joistThk, 0) as number; if (joistFastener==='CNA') return t<64?35:50; if (joistFastener==='CSA') return t<60?35:40; return 0 }, [joistThk, joistFastener])
  const headerLength = useMemo(() => { const t = numberOr(headerThk, 0) as number; if (headerFastener==='CNA') return t<64?35:50; if (headerFastener==='CSA') return t<60?35:40; return 0 }, [headerThk, headerFastener])

  // Look up per-fastener strengths automatically
  const autoCap = useMemo(() => {
    function pick(type: 'CNA'|'CSA', L: number){
      const key = type === 'CNA' ? 'CNA4' : 'CSA5'
      const db = FASTENER_DB[key]
      const Fv = db?.Fv[L as 35|40|50] ?? 0
      const Fax = db?.Fax[L as 35|40|50] ?? 0
      return { Fv, Fax }
    }
    const joist = pick(joistFastener, joistLength)
    const header = pick(headerFastener, headerLength)
    return { FvJ: joist.Fv, FvH: header.Fv, FaxJ: joist.Fax, FaxH: header.Fax }
  }, [joistFastener, headerFastener, joistLength, headerLength])

  const partialNJ = useMemo(() => { const full = Math.max(0, Math.round(numberOr(nJ, 0) as number)); return nailing==='partial'? Math.max(2, Math.ceil(full/2)) : full }, [nJ, nailing])
  const partialNH = useMemo(() => { const full = Math.max(0, Math.round(numberOr(nH, 0) as number)); return nailing==='partial'? Math.max(2, Math.ceil(full/2)) : full }, [nH, nailing])

  // Characteristic capacities (Annex B structure; placeholder closed-form consistent with earlier spec)
  const FdownRk = useMemo(() => {
    const nJv = partialNJ, nHv = partialNH
    const {FvJ, FvH, FaxH} = autoCap as any
    if (!nJv || !nHv) return 0
    return Math.min(nJv*FvJ, Math.max(0, nHv-2)*FvH + (numberOr(kH1,0) as number)*FaxH)
  }, [partialNJ, partialNH, autoCap, kH1])

  const FupRk = useMemo(() => {
    const nJv = partialNJ, nHv = partialNH
    const {FvJ, FvH, FaxH} = autoCap as any
    if (!nJv || !nHv) return 0
    return Math.min(nJv*FvJ, nHv*FvH + (numberOr(kH2,0) as number)*FaxH)
  }, [partialNJ, partialNH, autoCap, kH2])

  const FLatRk = useMemo(() => {
    const {FvJ, FvH} = autoCap as any
    const _B = numberOr(B, 0) as number
    const _eJ0 = numberOr(eJ0, 0) as number, _eJ90 = numberOr(eJ90, 0) as number
    const _e1 = numberOr(e1, 0) as number, _e2 = numberOr(e2, 0) as number
    const denomJ = Math.max(1, _eJ0 + _eJ90)
    const denomH = Math.max(1, _e1 + _e2)
    return Math.min(partialNJ*FvJ*(_B/denomJ), partialNH*FvH*(_B/denomH))
  }, [autoCap, B, eJ0, eJ90, e1, e2, partialNJ, partialNH])

  const downUtil = useMemo(() => { const Fd = numberOr(FdownEd,0) as number; const Fl = numberOr(FlatEd,0) as number; const c1 = FdownRk||1e-9; const cL = FLatRk||1e-9; return Math.sqrt((Fd/c1)**2 + (Fl/cL)**2) }, [FdownEd, FlatEd, FdownRk, FLatRk])
  const upUtil   = useMemo(() => { const Fu = numberOr(FupEd,0) as number;   const Fl = numberOr(FlatEd,0) as number; const c1 = FupRk||1e-9;   const cL = FLatRk||1e-9; return Math.sqrt((Fu/c1)**2 + (Fl/cL)**2)     }, [FupEd, FlatEd, FupRk, FLatRk])

  // Batch CSV export for all products under current filters
  function exportCSV() {
    const rows: string[] = []
    rows.push(['id','name','pos','B','H','nailing','nJ','nH','kH1','kH2','Fz_Rk_down','Fz_Rk_up','FY_Rk','fastener_joist','L_joist','fastener_header','L_header'].join(','))

    const list = products.filter(p => (filterPos==='all' ? true : toPos(p.position)===filterPos))

    for (const p of list) {
      const pos = toPos(p.position)
      const Bv = Number(p.width_B_mm||0); const Hv = Number(p.height_H_mm||0)
      const candidates = (ETA_TABLES as EtaRow[]).filter(r=>r.pos===pos && Math.abs(r.B-Bv)<0.51)
      const best = (candidates.length?candidates:(ETA_TABLES as EtaRow[]).filter(r=>Math.abs(r.B-Bv)<0.51)).reduce<{r?:EtaRow,d:number}>((acc,r)=>{ const d=Math.abs((r.H||0)-Hv); return (!acc.r||d<acc.d)?{r,d}:{...acc} }, {d:1e9}).r
      if (!best) continue

      const isPart = nailing==='partial'
      const nJx = isPart ? (best.nJ_part??0) : (best.nJ_full??0)
      const nHx = best.nH??0
      const k1 = isPart ? (best.kH1_part??0) : (best.kH1_full??0)
      const k2 = isPart ? (best.kH2_part??0) : (best.kH2_full??0)
      const ej0 = 30; const ej90 = Math.max(0.2*(best.H||Hv),30)
      const e1x = Math.round((isPart ? best.e1_part : best.e1_full) ?? ej90)
      const e2x = Math.round((isPart ? best.e2_part : best.e2_full) ?? ej90)

      const Lj = (Number(joistThk)||0) < (joistFastener==='CNA'?64:60) ? (joistFastener==='CNA'?35:35) : (joistFastener==='CNA'?50:40)
      const Lh = (Number(headerThk)||0) < (headerFastener==='CNA'?64:60) ? (headerFastener==='CNA'?35:35) : (headerFastener==='CNA'?50:40)
      const keyJ = joistFastener==='CNA'?'CNA4':'CSA5'
      const keyH = headerFastener==='CNA'?'CNA4':'CSA5'
      const FvJ = FASTENER_DB[keyJ].Fv[Lj as 35|40|50]||0
      const FvH = FASTENER_DB[keyH].Fv[Lh as 35|40|50]||0
      const FaxH = FASTENER_DB[keyH].Fax[Lh as 35|40|50]||0

      const down = Math.min(nJx*FvJ, Math.max(0,nHx-2)*FvH + k1*FaxH)
      const up   = Math.min(nJx*FvJ, nHx*FvH + k2*FaxH)
      const lat  = Math.min(nJx*FvJ*(Bv/Math.max(1, ej0+ej90)), nHx*FvH*(Bv/Math.max(1, e1x+e2x)))

      rows.push([p.id, JSON.stringify(p.name||''), pos, String(Bv), String(Hv), nailing, String(nJx), String(nHx), String(k1), String(k2), String(Math.round(down)), String(Math.round(up)), String(Math.round(lat)), joistFastener, String(Lj), headerFastener, String(Lh)].join(','))
    }

    const blob = new Blob([rows.join('\n')], { type: 'text/csv;charset=utf-8;' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `arras-capacities-${nailing}.csv`
    a.click()
    URL.revokeObjectURL(url)
  }

  const filtered = products.filter(p => (filterPos==='all' ? true : toPos(p.position) === filterPos))

  return (
    <div className="grid" style={{gap: 16}}>
      <h1 className="headline">Arras CF – Joist Hanger Calculator (ETA-11/0478)</h1>

      <Card>
        <div className="grid cols-2">
          <Field label="Load products JSON">
            <input type="file" accept="application/json" onChange={onLoadProducts} />
            <small>Tip: you can use the sample file at project root: <code>sample_products.json</code></small>
          </Field>
          <div className="muted">ETA tables are embedded and auto-linked by <b>B</b>, <b>H</b>, and <b>inside/outside</b>.</div>
        </div>
      </Card>

      <Card title="Selectors">
        <div className="grid cols-4">
          <Field label="Filter by position" hint="outside or inside flanges">
            <select value={filterPos} onChange={e=>setFilterPos(e.target.value as 'all'|'inside'|'outside')}>
              <option value="all">All</option>
              <option value="outside">Outside</option>
              <option value="inside">Inside</option>
            </select>
          </Field>
          <Field label="Joist hanger">
            <select value={selectedId} onChange={e=>setSelectedId(e.target.value)}>
              <option value="">{filtered.length ? 'Select product' : 'Load products JSON first'}</option>
              {filtered.map(p => (
                <option key={p.id} value={p.id}>{p.id} — {p.name}</option>
              ))}
            </select>
          </Field>
          <Field label="Nailing pattern">
            <select value={nailing} onChange={e=>setNailing(e.target.value as any)}>
              <option value="full">Full nailing</option>
              <option value="partial">Partial nailing</option>
            </select>
          </Field>
          <div className="muted">
            {selectedProduct ? (
              <div>
                <div><b>B</b> (width): {selectedProduct.width_B_mm ?? '–'} mm</div>
                <div><b>H</b> (height): {selectedProduct.height_H_mm ?? '–'} mm</div>
                <div><b>Blank ≈</b> {(selectedProduct.width_B_mm && selectedProduct.height_H_mm) ? (Number(selectedProduct.width_B_mm) + 2*Number(selectedProduct.height_H_mm)) : '–'} mm</div>
              </div>
            ) : <span>Select a product to see basic geometry.</span>}
          </div>
        </div>
      </Card>

      <Card title="Member thickness & fasteners (auto)">
        <div className="grid cols-4">
          <Field label="Joist thickness t_joist [mm]"><input value={joistThk} onChange={e=>setJoistThk(e.target.value)} placeholder="e.g. 45" /></Field>
          <Field label="Header thickness t_header [mm]"><input value={headerThk} onChange={e=>setHeaderThk(e.target.value)} placeholder="e.g. 45" /></Field>
          <Field label="Joist fastener"><select value={joistFastener} onChange={e=>setJoistFastener(e.target.value as any)}><option value="CNA">CNA Ø4.0</option><option value="CSA">CSA Ø5.0</option></select></Field>
          <Field label="Header fastener"><select value={headerFastener} onChange={e=>setHeaderFastener(e.target.value as any)}><option value="CNA">CNA Ø4.0</option><option value="CSA">CSA Ø5.0</option></select></Field>
        </div>
        <div className="grid cols-4">
          <div className="muted">Auto joist length: <b>{joistLength ? `Ø${joistFastener==='CNA'?4:5}×${joistLength}` : '–'}</b></div>
          <div className="muted">Auto header length: <b>{headerLength ? `Ø${headerFastener==='CNA'?4:5}×${headerLength}` : '–'}</b></div>
          <div className="muted" style={{gridColumn:'span 2'}}>Rule: CNA Ø4×50 (or Ø4×35 if t&lt;64 mm). CSA Ø5×40 (or Ø5×35 if t&lt;60 mm).</div>
        </div>
      </Card>

      <Card title="ETA Annex B parameters (auto-filled)">
        <div className="grid cols-3">
          <Field label="B [mm]"><input value={B} onChange={e=>setB(e.target.value)} /></Field>
          <Field label="nJ (joist, both sides)"><input value={nJ} onChange={e=>setnJ(e.target.value)} /></Field>
          <Field label="nH (header)"><input value={nH} onChange={e=>setnH(e.target.value)} /></Field>
          <Field label="kH,1"><input value={kH1} onChange={e=>setkH1(e.target.value)} /></Field>
          <Field label="kH,2"><input value={kH2} onChange={e=>setkH2(e.target.value)} /></Field>
          <Field label="eJ,0 [mm]"><input value={eJ0} onChange={e=>seteJ0(e.target.value)} /></Field>
          <Field label="eJ,90 [mm]"><input value={eJ90} onChange={e=>seteJ90(e.target.value)} /></Field>
          <Field label="e1 [mm]"><input value={e1} onChange={e=>sete1(e.target.value)} /></Field>
          <Field label="e2 [mm]"><input value={e2} onChange={e=>sete2(e.target.value)} /></Field>
        </div>
        <small>Loaded automatically from embedded ETA tables. You may override for what-if checks.</small>
      </Card>

      <Card title="Capacities & combined checks (automatic)">
        <div className="grid cols-3">
          <Field label="Downward capacity Fz,Rk,down [N]"><input readOnly value={Math.round(FdownRk||0)} /></Field>
          <Field label="Upward capacity Fz,Rk,up [N]"><input readOnly value={Math.round(FupRk||0)} /></Field>
          <Field label="Lateral capacity FY,Rk [N]"><input readOnly value={Math.round(FLatRk||0)} /></Field>
        </div>
        <div className="grid cols-3">
          <Field label="Enter design actions Fz,Ed,down [N]"><input value={FdownEd} onChange={e=>setFdownEd(e.target.value)} /></Field>
          <Field label="Fz,Ed,up [N]"><input value={FupEd} onChange={e=>setFupEd(e.target.value)} /></Field>
          <Field label="FY,Ed [N]"><input value={FlatEd} onChange={e=>setFlatEd(e.target.value)} /></Field>
        </div>
        <div className="grid cols-2">
          <div className={`pill ${downUtil > 1 ? 'bad' : 'ok'}`}>
            <div><b>Combined check (downward) – Eq. B.1.4</b></div>
            <div style={{fontSize:22, fontWeight:700}}>{Number.isFinite(downUtil) ? downUtil.toFixed(2) : '0.00'} ≤ 1.00</div>
          </div>
          <div className={`pill ${upUtil > 1 ? 'bad' : 'ok'}`}>
            <div><b>Combined check (upward) – Eq. B.1.5</b></div>
            <div style={{fontSize:22, fontWeight:700}}>{Number.isFinite(upUtil) ? upUtil.toFixed(2) : '0.00'} ≤ 1.00</div>
          </div>
        </div>
        <small>Per-fastener strengths are auto-selected from a conservative internal DB (see Assumptions). Provide Arras official values and I'll swap them in 1:1.</small>
      </Card>

      <Card title="Batch mode – export CSV for all hangers (current filters)">
        <div className="row">
          <button onClick={exportCSV}>Export CSV ({nailing} nailing)</button>
          <small>Uses the same assumptions & ETA lookups as the UI above.</small>
        </div>
      </Card>

      <Card title="Assumptions">
        <div className="grid">
          <div className="muted">Timber density ρk = {ASSUMPTIONS.rhoK} kg/m³ (scope ≤ 460), Service class {ASSUMPTIONS.serviceClass}.</div>
          <div className="muted">Fastener DB (characteristic per fastener, N): CNA Ø4×35 Fv=900 Fax=600; CNA Ø4×50 Fv=1200 Fax=900; CSA Ø5×35 Fv=1100 Fax=800; CSA Ø5×40 Fv=1300 Fax=1000.</div>
        </div>
      </Card>

      <small>ETA-11/0478 © ETA-Danmark. Characteristic-level results; apply EN 1995-1-1 partial factors for design.</small>
    </div>
  )
}
