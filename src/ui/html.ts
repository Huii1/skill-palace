/**
 * SkillPalace v0.2 — Architectural Memory Palace Workbench
 * Zero-build, self-contained local Web UI featuring:
 * 1. Three selectable architectural palettes (Florentine Archive / Swiss Blueprint / Eastern Pavilion)
 * 2. Interactive SVG Architectural Floorplan with live Journey routes & Associative Tunnels
 * 3. Custom Pointer-based physical drag-and-drop with cursor-following ghost card, edge auto-scroll,
 *    sticky floorplan drop targets, and 1-click Teleport room menu
 * 4. Full 5 Method-of-Loci pillars: Choose Palace, Walk Routes, Associative Links, Vivid Mnemonics, Spaced Recall Drills
 */
export function renderPalaceUiHtml(): string {
  return `<!DOCTYPE html>
<html lang="zh-CN">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>SkillPalace — 建筑级 AI 记忆宫殿</title>
  <style>
    /* =====================================================================
       Theme 1: Florentine Classical Archive (Warm Stone, Deep Cypress, Brass)
       ===================================================================== */
    :root, body[data-arch="florentine"] {
      --bg: #f1ebe0;
      --bg-grid: rgba(110, 92, 65, 0.08);
      --surface: #fbf8f1;
      --surface-alt: #e7dfd0;
      --ink: #1e241f;
      --ink-muted: #5e635a;
      --line: #cfc3ae;
      --line-strong: #8f7b5b;
      --accent: #1d3c30;
      --accent-ink: #f7f3ea;
      --highlight: #a8762c;
      --signal: #a63d2d;
      --route-stroke: #a63d2d;
      --route-ink: #ffffff;
      --link-stroke: #2e6b56;
      --room-fill: #faf6ed;
      --room-hover: #efe6d4;
      --room-active: #e2d4ba;
      --font-display: "Georgia", "Songti SC", "STSong", "Noto Serif SC", serif;
      --font-sans: "PingFang SC", "Segoe UI", "Microsoft YaHei", system-ui, sans-serif;
    }

    /* =====================================================================
       Theme 2: Swiss Engineering Blueprint (Prussian Blue, White Drafting Lines, Vermilion)
       ===================================================================== */
    body[data-arch="blueprint"] {
      --bg: #0c2138;
      --bg-grid: rgba(186, 214, 245, 0.09);
      --surface: #122c49;
      --surface-alt: #0a1a2e;
      --ink: #f0f6fd;
      --ink-muted: #c2daf2;
      --line: rgba(196, 222, 248, 0.36);
      --line-strong: rgba(235, 244, 255, 0.78);
      --accent: #e5533c;
      --accent-ink: #ffffff;
      --highlight: #f5bf5b;
      --signal: #ff6b54;
      --route-stroke: #f5bf5b;
      --route-ink: #0c2138;
      --link-stroke: #7ad3f6;
      --room-fill: #143356;
      --room-hover: #1b426d;
      --room-active: #214e80;
      --font-display: "DIN Alternate", "Segoe UI", "Microsoft YaHei", sans-serif;
      --font-sans: "Segoe UI", "PingFang SC", "Microsoft YaHei", system-ui, sans-serif;
    }

    /* =====================================================================
       Theme 3: Eastern Sutra Pavilion (Rice Paper, Charcoal Ink, Cinnabar Seal)
       ===================================================================== */
    body[data-arch="pavilion"] {
      --bg: #eae5dc;
      --bg-grid: rgba(45, 42, 38, 0.055);
      --surface: #f5f2eb;
      --surface-alt: #dfd8cc;
      --ink: #1e1c1a;
      --ink-muted: #625d55;
      --line: #c8bfb0;
      --line-strong: #46413b;
      --accent: #2c4c52;
      --accent-ink: #f7f5f0;
      --highlight: #9c6b32;
      --signal: #b23429;
      --route-stroke: #b23429;
      --route-ink: #ffffff;
      --link-stroke: #2c4c52;
      --room-fill: #f6f3ec;
      --room-hover: #eae2d5;
      --room-active: #dfd4c2;
      --font-display: "Kaiti SC", "STKaiti", "FangSong", "Georgia", serif;
      --font-sans: "PingFang SC", "Microsoft YaHei", system-ui, sans-serif;
    }

    * { box-sizing: border-box; }
    html, body { height: 100%; }
    body {
      margin: 0;
      font-family: var(--font-sans);
      color: var(--ink);
      background-color: var(--bg);
      background-image:
        linear-gradient(to right, var(--bg-grid) 1px, transparent 1px),
        linear-gradient(to bottom, var(--bg-grid) 1px, transparent 1px);
      background-size: 28px 28px;
      display: flex;
      flex-direction: column;
      overflow-x: hidden;
    }

    /* ---------- Top Architectural Masthead ---------- */
    .masthead {
      background: var(--surface);
      border-bottom: 2px solid var(--line-strong);
      padding: 12px 22px;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 16px;
      flex-wrap: wrap;
      position: sticky;
      top: 0;
      z-index: 40;
    }
    .mast-left { display: flex; align-items: center; gap: 14px; }
    .seal {
      width: 38px;
      height: 38px;
      border: 2px solid var(--signal);
      color: var(--signal);
      display: grid;
      place-items: center;
      font-family: var(--font-display);
      font-weight: 700;
      font-size: 16px;
      letter-spacing: 1px;
      background: transparent;
      flex-shrink: 0;
    }
    .mast-title {
      font-family: var(--font-display);
      font-size: 20px;
      font-weight: 700;
      margin: 0;
      letter-spacing: 0.5px;
    }
    .mast-sub {
      font-size: 12px;
      color: var(--ink-muted);
      margin-top: 2px;
    }

    .arch-switcher {
      display: inline-flex;
      border: 1px solid var(--line-strong);
      background: var(--surface-alt);
      padding: 2px;
      gap: 2px;
    }
    .arch-btn {
      border: none;
      background: transparent;
      color: var(--ink-muted);
      padding: 6px 11px;
      font-size: 12.5px;
      cursor: pointer;
      font-family: var(--font-sans);
    }
    .arch-btn.active {
      background: var(--accent);
      color: var(--accent-ink);
      font-weight: 600;
    }

    .mast-right {
      display: flex;
      align-items: center;
      gap: 10px;
      flex-wrap: wrap;
    }
    .token-ruler {
      display: flex;
      align-items: center;
      gap: 10px;
      padding: 6px 12px;
      border: 1px solid var(--line-strong);
      background: var(--surface-alt);
      font-size: 12.5px;
    }
    .token-ruler strong { color: var(--signal); font-size: 14px; }
    .btn {
      border: 1px solid var(--line-strong);
      background: var(--surface);
      color: var(--ink);
      padding: 6px 12px;
      font-size: 12.5px;
      cursor: pointer;
      font-family: var(--font-sans);
      transition: background 0.12s ease;
    }
    .btn:hover { background: var(--surface-alt); }
    .btn.solid {
      background: var(--accent);
      color: var(--accent-ink);
      border-color: var(--accent);
    }
    .btn.solid:hover { opacity: 0.9; }
    .btn.signal {
      border-color: var(--signal);
      color: var(--signal);
    }

    /* ---------- Main Architectural Split Workbench ---------- */
    .workbench {
      flex: 1;
      display: grid;
      grid-template-columns: minmax(520px, 1.35fr) minmax(380px, 1fr);
      min-height: 0;
    }
    @media (max-width: 1080px) {
      .workbench { grid-template-columns: 1fr; }
    }

    /* Left: Sticky Interactive Floorplan Canvas */
    .floorplan-pane {
      border-right: 1px solid var(--line-strong);
      padding: 16px 20px 20px;
      display: flex;
      flex-direction: column;
      gap: 12px;
      position: sticky;
      top: 66px;
      height: calc(100vh - 66px);
      overflow-y: auto;
    }
    @media (max-width: 1080px) {
      .floorplan-pane { position: static; height: auto; border-right: none; border-bottom: 1px solid var(--line-strong); }
    }

    .pane-bar {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
      flex-wrap: wrap;
    }
    .pane-heading {
      font-family: var(--font-display);
      font-size: 16px;
      font-weight: 700;
      margin: 0;
    }
    .route-pills {
      display: flex;
      gap: 6px;
      flex-wrap: wrap;
      align-items: center;
    }
    .route-pill {
      border: 1px solid var(--line);
      background: var(--surface);
      color: var(--ink);
      padding: 4px 10px;
      font-size: 12px;
      cursor: pointer;
    }
    .route-pill.active {
      border-color: var(--route-stroke);
      background: var(--route-stroke);
      color: #fff;
      font-weight: 600;
    }

    .svg-frame {
      background: var(--surface);
      border: 2px solid var(--line-strong);
      padding: 10px;
      position: relative;
    }
    .svg-frame::before {
      content: "";
      position: absolute;
      inset: 4px;
      border: 1px solid var(--line);
      pointer-events: none;
    }
    svg#palaceSvg {
      width: 100%;
      height: auto;
      display: block;
      user-select: none;
    }
    .svg-room { cursor: pointer; }
    .svg-room rect.room-box {
      fill: var(--room-fill);
      stroke: var(--line-strong);
      stroke-width: 1.5;
      transition: fill 0.12s ease, stroke 0.12s ease;
    }
    .svg-room:hover rect.room-box { fill: var(--room-hover); }
    .svg-room.selected rect.room-box {
      fill: var(--room-active);
      stroke: var(--accent);
      stroke-width: 2.6;
    }
    .svg-room.drop-target rect.room-box {
      fill: var(--room-active);
      stroke: var(--signal);
      stroke-width: 3.2;
      stroke-dasharray: 6 3;
    }
    .svg-room.search-lit rect.room-box {
      stroke: var(--highlight);
      stroke-width: 3;
    }
    .svg-door-no {
      font-family: var(--font-display);
      font-size: 12px;
      fill: var(--highlight);
      font-weight: 700;
    }
    .svg-room-name {
      font-family: var(--font-display);
      font-size: 17px;
      fill: var(--ink);
      font-weight: 700;
    }
    .svg-room-wing {
      font-size: 11.5px;
      fill: var(--ink-muted);
    }
    .svg-room-meta {
      font-size: 12.5px;
      fill: var(--ink);
      font-weight: 600;
    }
    .svg-mnemonic-mini {
      font-size: 11.5px;
      fill: var(--ink-muted);
    }

    /* Hot Pocket & Client Strip under Floorplan */
    .floor-footer {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 12px;
    }
    @media (max-width: 720px) { .floor-footer { grid-template-columns: 1fr; } }
    .ledger-box {
      background: var(--surface);
      border: 1px solid var(--line);
      padding: 10px 12px;
    }
    .ledger-title {
      font-family: var(--font-display);
      font-size: 13px;
      font-weight: 700;
      margin-bottom: 6px;
      display: flex;
      justify-content: space-between;
      align-items: center;
    }
    .tag-wrap { display: flex; flex-wrap: wrap; gap: 5px; }
    .tag {
      font-size: 11.5px;
      padding: 2px 8px;
      border: 1px solid var(--line);
      background: var(--surface-alt);
      color: var(--ink);
      white-space: nowrap;
      flex-shrink: 0;
    }
    .tag.pin { border-color: var(--highlight); color: var(--highlight); font-weight: 600; }

    /* Right: Independently Scrollable Drawer Workbench */
    .drawer-pane {
      display: flex;
      flex-direction: column;
      height: calc(100vh - 66px);
      background: var(--surface);
    }
    @media (max-width: 1080px) { .drawer-pane { height: auto; } }

    .tabs-bar {
      display: grid;
      grid-template-columns: repeat(7, 1fr);
      border-bottom: 1px solid var(--line-strong);
      background: var(--surface-alt);
      flex-shrink: 0;
    }
    .stage-switch {
      display: inline-flex;
      border: 1px solid var(--line-strong);
      background: var(--surface-alt);
      overflow: hidden;
    }
    .stage-btn {
      border: none;
      background: transparent;
      color: var(--ink-muted);
      padding: 4px 10px;
      font-size: 12px;
      font-weight: 600;
      cursor: pointer;
    }
    .stage-btn.active {
      background: var(--accent);
      color: var(--accent-ink);
    }
    #graphStage {
      display: none;
      flex-direction: column;
      gap: 8px;
    }
    #graphStage.active { display: flex; }
    .graph-toolbar {
      display: flex;
      align-items: center;
      justify-content: space-between;
      flex-wrap: wrap;
      gap: 8px;
      font-size: 11.5px;
      padding: 6px 8px;
      background: var(--surface-alt);
      border: 1px solid var(--line);
    }
    .graph-legend {
      display: flex;
      flex-wrap: wrap;
      gap: 8px;
      align-items: center;
    }
    .g-dot {
      display: inline-block;
      width: 9px;
      height: 9px;
      border-radius: 50%;
      margin-right: 3px;
      vertical-align: middle;
    }
    canvas#graphCanvas {
      width: 100%;
      height: 495px;
      display: block;
      background: radial-gradient(circle at 50% 45%, var(--surface) 0%, var(--surface-alt) 100%);
      border: 1px solid var(--line);
      cursor: grab;
    }
    canvas#graphCanvas:active { cursor: grabbing; }
    .shield-grid {
      display: grid;
      grid-template-columns: repeat(3, 1fr);
      gap: 8px;
      margin-bottom: 10px;
    }
    .shield-stat {
      border: 1px solid var(--line);
      background: var(--surface-alt);
      padding: 8px 10px;
    }
    .shield-stat .s-label { font-size: 11px; color: var(--ink-muted); }
    .shield-stat .s-val { font-family: var(--font-display); font-size: 18px; font-weight: 700; margin-top: 2px; }
    .sev-badge {
      display: inline-block;
      font-size: 10.5px;
      font-weight: 700;
      padding: 1px 6px;
      border: 1px solid currentColor;
      text-transform: uppercase;
      margin-right: 4px;
    }
    .sev-critical, .sev-high { color: #b91c1c; background: rgba(185, 28, 28, 0.08); }
    .sev-medium { color: #b45309; background: rgba(180, 83, 9, 0.08); }
    .sev-low { color: var(--ink-muted); background: var(--surface-alt); }
    .upd-dirty { color: #7e22ce; border-color: #7e22ce; background: rgba(126, 34, 206, 0.08); }
    .upd-avail { color: #b45309; border-color: #b45309; background: rgba(180, 83, 9, 0.08); }
    .upd-ok { color: #15803d; border-color: #15803d; background: rgba(21, 128, 61, 0.08); }
    .tab-btn {
      border: none;
      border-right: 1px solid var(--line);
      background: transparent;
      color: var(--ink-muted);
      padding: 11px 6px;
      font-size: 12.5px;
      font-weight: 600;
      cursor: pointer;
      font-family: var(--font-sans);
    }
    .tab-btn:last-child { border-right: none; }
    .tab-btn.active {
      background: var(--surface);
      color: var(--ink);
      box-shadow: inset 0 -3px 0 var(--signal);
    }

    .drawer-scroll {
      flex: 1;
      overflow-y: auto;
      padding: 16px 18px 80px;
    }

    /* Mnemonic Story Banner */
    .mnemonic-plaque {
      border-left: 4px solid var(--highlight);
      background: var(--surface-alt);
      padding: 10px 12px;
      margin-bottom: 14px;
    }
    .mnemonic-head {
      display: flex;
      justify-content: space-between;
      align-items: center;
      font-size: 12px;
      color: var(--highlight);
      font-weight: 700;
      margin-bottom: 4px;
    }
    .mnemonic-text {
      font-family: var(--font-display);
      font-size: 13.5px;
      line-height: 1.55;
      color: var(--ink);
    }

    .filter-row {
      display: flex;
      gap: 8px;
      margin-bottom: 12px;
    }
    .input {
      flex: 1;
      border: 1px solid var(--line-strong);
      background: var(--surface);
      color: var(--ink);
      padding: 7px 10px;
      font-size: 13px;
      outline: none;
      font-family: var(--font-sans);
    }
    .input:focus { border-color: var(--accent); }

    /* Draggable Capability Rows */
    .shelf-label {
      font-family: var(--font-display);
      font-size: 13px;
      font-weight: 700;
      color: var(--ink-muted);
      border-bottom: 1px solid var(--line);
      padding-bottom: 4px;
      margin: 14px 0 8px;
      display: flex;
      justify-content: space-between;
    }
    .cap-row {
      border: 1px solid var(--line);
      background: var(--surface);
      padding: 9px 10px;
      margin-bottom: 7px;
      display: flex;
      flex-direction: column;
      gap: 5px;
      transition: border-color 0.12s ease;
    }
    .cap-row:hover { border-color: var(--line-strong); }
    .cap-row.linked-highlight {
      border-color: var(--link-stroke);
      box-shadow: inset 3px 0 0 var(--link-stroke);
    }
    .cap-row.dragging-source { opacity: 0.35; border-style: dashed; }

    .cap-top {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
    }
    .cap-title-group {
      display: flex;
      align-items: center;
      gap: 7px;
      min-width: 0;
    }
    .drag-handle {
      cursor: grab;
      padding: 2px 5px;
      border: 1px solid var(--line);
      background: var(--surface-alt);
      color: var(--ink-muted);
      font-size: 12px;
      user-select: none;
      flex-shrink: 0;
    }
    .drag-handle:active { cursor: grabbing; }
    .kind-stamp {
      font-size: 10.5px;
      font-weight: 700;
      padding: 1px 6px;
      border: 1px solid var(--line-strong);
      flex-shrink: 0;
    }
    .kind-stamp.mcp { border-color: var(--signal); color: var(--signal); }
    .kind-stamp.skill { border-color: var(--accent); color: var(--accent); }
    body[data-arch="blueprint"] .kind-stamp.skill { border-color: #6cc5e8; color: #6cc5e8; }

    .cap-name {
      font-weight: 600;
      font-size: 13.5px;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
      cursor: pointer;
    }
    .cap-name:hover { text-decoration: underline; }
    .cap-desc {
      font-size: 12px;
      color: var(--ink-muted);
      line-height: 1.4;
      display: -webkit-box;
      -webkit-line-clamp: 2;
      -webkit-box-orient: vertical;
      overflow: hidden;
    }
    .cap-cue {
      font-size: 11.5px;
      color: var(--highlight);
      font-style: italic;
    }
    .cap-actions {
      display: flex;
      align-items: center;
      gap: 5px;
      flex-shrink: 0;
    }
    .mini-btn {
      border: 1px solid var(--line);
      background: var(--surface-alt);
      color: var(--ink);
      padding: 2px 7px;
      font-size: 11.5px;
      cursor: pointer;
      white-space: nowrap;
    }
    .mini-btn.link-btn {
      min-width: 36px;
      text-align: center;
    }
    .btn:disabled {
      opacity: 0.48;
      cursor: not-allowed;
    }
    .mini-btn:hover { border-color: var(--line-strong); }
    .mini-btn.active-pin {
      border-color: var(--highlight);
      background: var(--highlight);
      color: #fff;
    }
    .cap-links-bar {
      display: flex;
      gap: 5px;
      flex-wrap: wrap;
      font-size: 11px;
    }
    .link-chip {
      border: 1px solid var(--link-stroke);
      color: var(--link-stroke);
      padding: 1px 6px;
      cursor: pointer;
    }

    /* Custom Physical Floating Drag Ghost */
    #dragGhost {
      position: fixed;
      z-index: 1000;
      pointer-events: none;
      display: none;
      background: var(--accent);
      color: var(--accent-ink);
      border: 2px solid var(--highlight);
      padding: 8px 14px;
      font-size: 13px;
      font-weight: 700;
      box-shadow: 0 14px 30px rgba(0, 0, 0, 0.32);
      transform: rotate(-2deg);
      max-width: 280px;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }

    /* Sticky Bottom Quick Drop Dock (appears automatically while dragging!) */
    #quickDropDock {
      position: fixed;
      left: 50%;
      bottom: 16px;
      transform: translateX(-50%) translateY(120%);
      z-index: 900;
      background: var(--surface);
      border: 2px solid var(--signal);
      padding: 10px 14px;
      box-shadow: 0 16px 40px rgba(0, 0, 0, 0.35);
      display: flex;
      align-items: center;
      gap: 8px;
      flex-wrap: wrap;
      max-width: 94vw;
      transition: transform 0.16s ease;
    }
    #quickDropDock.visible { transform: translateX(-50%) translateY(0); }
    .dock-slot {
      border: 1px dashed var(--line-strong);
      background: var(--surface-alt);
      padding: 6px 10px;
      font-size: 12px;
      font-weight: 600;
      color: var(--ink);
    }
    .dock-slot.over {
      border-style: solid;
      border-color: var(--signal);
      background: var(--signal);
      color: #fff;
    }

    /* Journey & Review Cards */
    .station-card {
      border: 1px solid var(--line);
      border-left: 4px solid var(--route-stroke);
      padding: 10px 12px;
      margin-bottom: 10px;
      background: var(--surface);
    }
    .station-step {
      display: inline-grid;
      place-items: center;
      width: 22px;
      height: 22px;
      background: var(--route-stroke);
      color: #fff;
      font-size: 12px;
      font-weight: 700;
      margin-right: 8px;
    }
    .review-meter {
      display: grid;
      grid-template-columns: repeat(3, 1fr);
      gap: 8px;
      margin-bottom: 14px;
    }
    .meter-cell {
      border: 1px solid var(--line);
      background: var(--surface-alt);
      padding: 10px;
      text-align: center;
    }
    .meter-cell strong { display: block; font-size: 20px; font-family: var(--font-display); }
    .meter-cell span { font-size: 11.5px; color: var(--ink-muted); }

    .drill-card {
      border: 2px solid var(--line-strong);
      background: var(--surface);
      padding: 14px;
      margin-bottom: 12px;
    }

    /* Modal & Popover */
    .modal-bg {
      position: fixed;
      inset: 0;
      background: rgba(10, 14, 18, 0.65);
      display: none;
      align-items: center;
      justify-content: center;
      z-index: 950;
      padding: 20px;
    }
    .modal-bg.open { display: flex; }
    .modal-box {
      background: var(--surface);
      border: 2px solid var(--line-strong);
      max-width: 780px;
      width: 100%;
      max-height: 85vh;
      display: flex;
      flex-direction: column;
    }
    .modal-head {
      padding: 12px 16px;
      border-bottom: 1px solid var(--line);
      display: flex;
      justify-content: space-between;
      align-items: center;
      font-family: var(--font-display);
      font-weight: 700;
    }
    .modal-body {
      padding: 16px;
      overflow-y: auto;
      font-size: 13px;
      line-height: 1.6;
    }
    pre.code-view {
      white-space: pre-wrap;
      font-family: ui-monospace, Consolas, monospace;
      font-size: 12px;
      background: var(--surface-alt);
      padding: 12px;
      border: 1px solid var(--line);
      margin: 0;
    }
    .toast {
      position: fixed;
      top: 76px;
      right: 22px;
      background: var(--accent);
      color: var(--accent-ink);
      border: 1px solid var(--highlight);
      padding: 9px 14px;
      font-size: 12.5px;
      z-index: 1100;
      opacity: 0;
      pointer-events: none;
      transition: opacity 0.18s ease;
    }
    .toast.show { opacity: 1; }
  </style>
</head>
<body data-arch="florentine">
  <header class="masthead">
    <div class="mast-left">
      <div class="seal" id="palaceSeal">宫</div>
      <div>
        <h1 class="mast-title">SkillPalace · 记忆宫殿建筑图谱</h1>
        <div class="mast-sub" id="archTagline">选择宫殿 · 规划路线 · 关联连桥 · 夸张意象 · 间隔复习</div>
      </div>
    </div>

    <div class="arch-switcher" id="archSwitcher" title="选择你的记忆宫殿建筑风格"></div>

    <div class="mast-right">
      <div class="token-ruler">
        <span>启动压缩</span>
        <strong id="savedPct">--%</strong>
        <span id="tokenRange">-- → --</span>
      </div>
      <button class="btn" onclick="runScan()">重新扫描</button>
      <button class="btn" onclick="showDoctor()">🩺 宫殿体检</button>
      <button class="btn" onclick="showMcpSnippet()">📋 通用配置</button>
      <button class="btn" onclick="previewApply()">生效预览</button>
      <button class="btn signal" onclick="showBackups()">快照回滚</button>
    </div>
  </header>

  <div class="workbench">
    <!-- Left Sticky SVG Architectural Floorplan -->
    <section class="floorplan-pane">
      <div class="pane-bar">
        <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap;">
          <div class="stage-switch" role="tablist" aria-label="主舞台视图切换">
            <button class="stage-btn active" id="btnStageFloor" onclick="setStageMode('floorplan')">🏛️ 建筑平面图</button>
            <button class="stage-btn" id="btnStageGraph" onclick="setStageMode('graph')">🌌 知识星图</button>
          </div>
          <h2 class="pane-heading" id="floorHeading">宫殿平面图（点击房间推门 · 拖卡片到此即刻搬家）</h2>
        </div>
        <div class="route-pills" id="routePills"></div>
      </div>

      <div class="svg-frame">
        <svg id="palaceSvg" viewBox="0 0 1020 540" xmlns="http://www.w3.org/2000/svg"></svg>
        <div id="graphStage">
          <div class="graph-toolbar">
            <div class="graph-legend">
              <span><i class="g-dot" style="background:#b45309"></i>房间</span>
              <span><i class="g-dot" style="background:#0f766e"></i>Skill</span>
              <span><i class="g-dot" style="background:#2563eb"></i>MCP</span>
              <span><i class="g-dot" style="background:#9333ea"></i>记忆</span>
              <span><i class="g-dot" style="background:#dc2626"></i>连招</span>
              <span id="graphStatsText" style="color:var(--ink-muted);margin-left:4px;">加载中...</span>
            </div>
            <div style="display:flex;gap:6px;align-items:center;">
              <select id="graphRoomFilter" class="input" style="padding:2px 6px;font-size:11.5px;width:auto;" onchange="loadKnowledgeGraph(true)">
                <option value="all">全部房间星图</option>
              </select>
              <button class="mini-btn" onclick="resetGraphView()">重置视角</button>
              <button class="mini-btn" onclick="loadKnowledgeGraph(true)">刷新</button>
            </div>
          </div>
          <canvas id="graphCanvas" width="1000" height="495"></canvas>
        </div>
      </div>

      <div class="floor-footer">
        <div class="ledger-box">
          <div class="ledger-title">
            <span>随身热装（Hot Pocket 原生直连）</span>
            <span id="hotCount" style="color:var(--highlight)">0</span>
          </div>
          <div class="tag-wrap" id="hotPocketTags"></div>
        </div>
        <div class="ledger-box">
          <div class="ledger-title">
            <span>已纳管客户端与记忆牢固度</span>
            <span id="memStrengthBadge" style="color:var(--signal)">--%</span>
          </div>
          <div class="tag-wrap" id="clientTags"></div>
        </div>
      </div>
    </section>

    <!-- Right Independently Scrollable Drawer -->
    <aside class="drawer-pane">
      <nav class="tabs-bar">
        <button class="tab-btn active" data-tab="room" onclick="switchTab('room')" style="padding:9px 2px;font-size:11.5px;">🏛️ 房间</button>
        <button class="tab-btn" data-tab="memory" onclick="switchTab('memory')" style="padding:9px 2px;font-size:11.5px;">🧠 记忆</button>
        <button class="tab-btn" data-tab="journeys" onclick="switchTab('journeys')" style="padding:9px 2px;font-size:11.5px;">🧭 路线</button>
        <button class="tab-btn" data-tab="review" onclick="switchTab('review')" style="padding:9px 2px;font-size:11.5px;">🎯 复习</button>
        <button class="tab-btn" data-tab="locate" onclick="switchTab('locate')" style="padding:9px 2px;font-size:11.5px;">🔍 定位</button>
        <button class="tab-btn" data-tab="scout" onclick="switchTab('scout')" style="padding:9px 2px;font-size:11.5px;">🧬 进化</button>
        <button class="tab-btn" data-tab="shield" onclick="switchTab('shield')" style="padding:9px 2px;font-size:11.5px;">🛡️ 守护</button>
      </nav>
      <div class="drawer-scroll" id="drawerScroll"></div>
    </aside>
  </div>

  <!-- Physical Drag Ghost + Sticky Quick Drop Dock -->
  <div id="dragGhost"></div>
  <div id="quickDropDock"></div>

  <!-- Modal -->
  <div class="modal-bg" id="modalBg" onclick="if(event.target===this)closeModal()">
    <div class="modal-box" role="dialog" aria-modal="true" aria-labelledby="modalTitle">
      <div class="modal-head">
        <span id="modalTitle">详情</span>
        <button class="btn" onclick="closeModal()">关闭</button>
      </div>
      <div class="modal-body" id="modalBody"></div>
    </div>
  </div>

  <div class="toast" id="toast"></div>

  <script>
    let DATA = null;
    let ACTIVE_ROOM = "industrial-automation";
    let ACTIVE_TAB = "room";
    let ACTIVE_JOURNEY_ID = null;
    let HIGHLIGHT_ITEM_ID = null;
    let SEARCH_LIT_ROOMS = new Set();
    let ROOM_FILTER = "";
    let DRILL_INDEX = 0;
    let MEM_FILTER_TIER = "all";
    let MEM_FILTER_AGENT = "all";
    let MEM_FILTER_QUERY = "";
    let MEM_INCLUDE_HISTORY = false;

    // Physical Pointer Drag State
    let DRAG = null;
    let AUTO_SCROLL_RAF = null;

    function showToast(msg) {
      const el = document.getElementById("toast");
      el.textContent = msg;
      el.classList.add("show");
      clearTimeout(el._t);
      el._t = setTimeout(() => el.classList.remove("show"), 2600);
    }

    function openModal(title, htmlContent) {
      document.getElementById("modalTitle").textContent = title;
      document.getElementById("modalBody").innerHTML = htmlContent;
      document.getElementById("modalBg").classList.add("open");
    }

    function closeModal() {
      document.getElementById("modalBg").classList.remove("open");
    }

    function esc(s) {
      return String(s || "")
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;");
    }

    async function api(path, options = {}) {
      const res = await fetch(path, {
        headers: { "Content-Type": "application/json" },
        ...options
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "请求失败");
      return data;
    }

    function getCurrentArchSpec() {
      const archId = DATA.state.architecture || "florentine";
      return DATA.architectures.find((a) => a.id === archId) || DATA.architectures[0];
    }

    async function loadData(keepRoom = true) {
      DATA = await api("/api/state");
      const arch = getCurrentArchSpec();
      document.body.setAttribute("data-arch", arch.id);
      document.getElementById("palaceSeal").textContent =
        arch.id === "pavilion" ? "藏" : arch.id === "blueprint" ? "BP" : "宫";
      document.getElementById("archTagline").textContent = arch.nameZh + " · " + arch.tagline;

      if (!keepRoom || !DATA.state.rooms.some((r) => r.id === ACTIVE_ROOM)) {
        ACTIVE_ROOM = DATA.state.rooms[0]?.id || "inbox";
      }

      renderMasthead();
      renderRoutePills();
      renderFloorplanSvg();
      renderFloorFooter();
      renderQuickDropDock();
      renderRightDrawer();
    }

    function renderMasthead() {
      const { audit, architectures, state } = DATA;
      document.getElementById("savedPct").textContent = "-" + audit.savedPercent + "%";
      document.getElementById("tokenRange").textContent =
        audit.before.totalStartupTokens.toLocaleString() + " → " + audit.after.totalStartupTokens.toLocaleString() + " t";

      const sw = document.getElementById("archSwitcher");
      sw.innerHTML = architectures
        .map(
          (a) =>
            '<button class="arch-btn ' +
            (a.id === state.architecture ? "active" : "") +
            '" onclick="selectArchitecture(\\'' + a.id + '\\')">' +
            esc(a.nameZh) +
            "</button>"
        )
        .join("");
    }

    async function selectArchitecture(archId) {
      await api("/api/architecture", { method: "POST", body: JSON.stringify({ architecture: archId }) });
      showToast("已切换宫殿建筑风格");
      await loadData(true);
    }

    function renderRoutePills() {
      const journeys = DATA.state.journeys || [];
      const wrap = document.getElementById("routePills");
      let html =
        '<button class="route-pill ' +
        (!ACTIVE_JOURNEY_ID ? "active" : "") +
        '" onclick="toggleJourney(null)">全殿视图</button>';
      for (const j of journeys) {
        html +=
          '<button class="route-pill ' +
          (ACTIVE_JOURNEY_ID === j.id ? "active" : "") +
          '" onclick="toggleJourney(\\'' + j.id + '\\')">🧭 ' +
          esc(j.title.replace("路线", "")) +
          "</button>";
      }
      wrap.innerHTML = html;
    }

    function toggleJourney(id) {
      ACTIVE_JOURNEY_ID = ACTIVE_JOURNEY_ID === id ? null : id;
      renderRoutePills();
      renderFloorplanSvg();
      if (ACTIVE_JOURNEY_ID) {
        ACTIVE_TAB = "journeys";
        updateTabButtons();
        renderRightDrawer();
      }
    }

    let LAST_DRILL_FEEDBACK = null;

    function renderFloorplanSvg() {
      const svg = document.getElementById("palaceSvg");
      const arch = getCurrentArchSpec();
      const skills = Object.values(DATA.state.skills);
      const mcps = Object.values(DATA.state.mcpServers);
      const rooms = DATA.state.rooms;

      let out = "";
      // Uniform outer architectural wall & corridor guidelines (1020x540 canvas)
      out += '<rect x="8" y="8" width="1004" height="524" fill="none" stroke="var(--line-strong)" stroke-width="2" />';
      out += '<line x1="343" y1="16" x2="343" y2="524" stroke="var(--line)" stroke-dasharray="4 4" />';
      out += '<line x1="677" y1="16" x2="677" y2="524" stroke="var(--line)" stroke-dasharray="4 4" />';
      out += '<line x1="16" y1="183" x2="1004" y2="183" stroke="var(--line)" stroke-dasharray="4 4" />';
      out += '<line x1="16" y1="357" x2="1004" y2="357" stroke="var(--line)" stroke-dasharray="4 4" />';

      const roomGeos = {};

      for (const room of rooms) {
        const geo = arch.floorplanCoords[room.id];
        if (!geo) continue;
        roomGeos[room.id] = geo;

        const rSkills = skills.filter((s) => s.room === room.id);
        const rMcps = mcps.filter((m) => m.room === room.id);
        const rCombos = DATA.state.combos.filter((c) => c.room === room.id);

        const isSelected = room.id === ACTIVE_ROOM;
        const isLit = SEARCH_LIT_ROOMS.has(room.id);
        const cls =
          "svg-room" +
          (isSelected ? " selected" : "") +
          (isLit ? " search-lit" : "");

        const mnemonicShort = (room.mnemonic || "").slice(0, 20) + ((room.mnemonic || "").length > 20 ? "…" : "");

        out += '<g class="' + cls + '" data-drop-room="' + room.id + '" onclick="selectRoom(\\'' + room.id + '\\')">';
        out += '<rect class="room-box" x="' + geo.x + '" y="' + geo.y + '" width="' + geo.w + '" height="' + geo.h + '" rx="2" />';
        // Uniform door notch on bottom wall
        const doorX = geo.x + geo.w / 2 - 18;
        out += '<line x1="' + doorX + '" y1="' + (geo.y + geo.h) + '" x2="' + (doorX + 36) + '" y2="' + (geo.y + geo.h) + '" stroke="var(--surface)" stroke-width="4" />';
        out += '<text class="svg-door-no" x="' + (geo.x + 12) + '" y="' + (geo.y + 23) + '">' + esc(geo.doorNo) + " · " + esc(geo.wing) + "</text>";
        out += '<text class="svg-room-name" x="' + (geo.x + 12) + '" y="' + (geo.y + 52) + '">' + esc(room.nameZh) + "</text>";
        out += '<text class="svg-room-meta" x="' + (geo.x + 12) + '" y="' + (geo.y + 78) + '">' + rSkills.length + " Skills  |  " + rMcps.length + " MCPs" + (rCombos.length ? "  |  " + rCombos.length + " 连招" : "") + "</text>";
        out += '<text class="svg-mnemonic-mini" x="' + (geo.x + 12) + '" y="' + (geo.y + 102) + '">「' + esc(mnemonicShort) + '」</text>';

        // Uniform bookshelf density ticks with identical 14-unit bottom clearance across all 9 rooms
        const totalUnits = Math.min(25, rSkills.length + rMcps.length);
        const barBottomY = geo.y + geo.h - 14;
        for (let i = 0; i < totalUnits; i++) {
          const bx = geo.x + 12 + i * 11;
          const isMcpBar = i < rMcps.length;
          const barH = isMcpBar ? 12 : 8;
          out +=
            '<rect x="' +
            bx +
            '" y="' +
            (barBottomY - barH) +
            '" width="7" height="' +
            barH +
            '" fill="' +
            (isMcpBar ? "var(--signal)" : "var(--highlight)") +
            '" opacity="0.85" />';
        }
        out += "</g>";
      }

      // Draw Active Journey Path along dedicated top-right station rails & corridor channels (zero text overlap!)
      if (ACTIVE_JOURNEY_ID) {
        const j = (DATA.state.journeys || []).find((x) => x.id === ACTIVE_JOURNEY_ID);
        if (j && j.stations.length > 0) {
          const countPerRoom = {};
          for (const st of j.stations) {
            countPerRoom[st.room] = (countPerRoom[st.room] || 0) + 1;
          }
          const idxPerRoom = {};
          const pts = [];
          for (const st of j.stations) {
            const g = roomGeos[st.room];
            if (!g) continue;
            const totalInRoom = countPerRoom[st.room];
            const idx = idxPerRoom[st.room] || 0;
            idxPerRoom[st.room] = idx + 1;
            // Place numbered station nodes left-to-right along the top-right clear rail inside each room
            const railStartX = g.x + g.w - 18 - (totalInRoom - 1) * 26;
            const px = railStartX + idx * 26;
            const py = g.y + 22;
            pts.push({ x: px, y: py, room: st.room, geo: g, step: st.step });
          }

          // Route segments: same-room uses clean rail; cross-room exits right edge into clean corridor channels
          for (let i = 0; i < pts.length - 1; i++) {
            const a = pts[i];
            const b = pts[i + 1];
            let pathD = "";
            if (a.room === b.room) {
              pathD = "M " + a.x + " " + a.y + " L " + b.x + " " + b.y;
            } else {
              // Exit right wall cleanly into the 30px vertical corridor, route through corridor lanes without touching interior bars
              const aOutX = a.geo.x + a.geo.w + 15;
              const bOutX = b.geo.x + b.geo.w + 15;
              const aTopLane = a.geo.y - 15;
              const bTopLane = b.geo.y - 15;
              if (a.geo.x === b.geo.x) {
                // Same column: direct vertical hop along right corridor channel
                pathD =
                  "M " + (a.x + 11) + " " + a.y +
                  " L " + aOutX + " " + a.y +
                  " L " + aOutX + " " + b.y +
                  " L " + (b.x + 11) + " " + b.y;
              } else if (a.geo.y === b.geo.y) {
                // Same row: exit top corridor lane cleanly above rooms
                const laneY = aTopLane > 12 ? aTopLane : a.geo.y + a.geo.h + 15;
                pathD =
                  "M " + a.x + " " + (a.y - 11) +
                  " L " + a.x + " " + laneY +
                  " L " + b.x + " " + laneY +
                  " L " + b.x + " " + (b.y - 11);
              } else {
                // Different row and column: exit right corridor -> horizontal corridor -> enter target top corridor
                const horizLane = bTopLane > 12 ? bTopLane : b.geo.y + b.geo.h + 15;
                pathD =
                  "M " + (a.x + 11) + " " + a.y +
                  " L " + aOutX + " " + a.y +
                  " L " + aOutX + " " + horizLane +
                  " L " + b.x + " " + horizLane +
                  " L " + b.x + " " + (b.y - 11);
              }
            }
            out += '<path d="' + pathD + '" fill="none" stroke="var(--route-stroke)" stroke-width="2.6" stroke-dasharray="6 4" stroke-linejoin="round" pointer-events="none" />';
          }

          for (const pt of pts) {
            out += '<g pointer-events="none">';
            out += '<circle cx="' + pt.x + '" cy="' + pt.y + '" r="11" fill="var(--route-stroke)" stroke="var(--surface)" stroke-width="2" />';
            out += '<text x="' + pt.x + '" y="' + (pt.y + 4) + '" text-anchor="middle" fill="var(--route-ink)" font-size="11.5" font-weight="700">' + pt.step + "</text>";
            out += "</g>";
          }
        }
      }

      // Draw Associative Tunnels for currently highlighted item along bottom door corridors
      if (HIGHLIGHT_ITEM_ID) {
        const item = DATA.state.skills[HIGHLIGHT_ITEM_ID] || DATA.state.mcpServers[HIGHLIGHT_ITEM_ID];
        if (item && roomGeos[item.room]) {
          const srcG = roomGeos[item.room];
          const peers = DATA.links
            .filter((l) => l.from === HIGHLIGHT_ITEM_ID || l.to === HIGHLIGHT_ITEM_ID)
            .map((l) => (l.from === HIGHLIGHT_ITEM_ID ? l.to : l.from));
          for (const pid of peers) {
            const pObj = DATA.state.skills[pid] || DATA.state.mcpServers[pid];
            if (!pObj || !roomGeos[pObj.room] || pObj.room === item.room) continue;
            const dstG = roomGeos[pObj.room];
            const sx = srcG.x + srcG.w / 2;
            const sy = srcG.y + srcG.h;
            const dx = dstG.x + dstG.w / 2;
            const dy = dstG.y + dstG.h;
            const laneY = Math.min(524, Math.max(sy, dy) + 12);
            out +=
              '<path d="M ' + sx + " " + sy + " L " + sx + " " + laneY + " L " + dx + " " + laneY + " L " + dx + " " + dy +
              '" fill="none" stroke="var(--link-stroke)" stroke-width="2.4" stroke-dasharray="4 3" pointer-events="none" />';
          }
        }
      }

      svg.innerHTML = out;
    }

    function renderFloorFooter() {
      const pinnedSkills = Object.values(DATA.state.skills).filter((s) => s.pinned);
      const pinnedMcps = Object.values(DATA.state.mcpServers).filter((m) => m.pinned);
      document.getElementById("hotCount").textContent =
        pinnedSkills.length + "S / " + pinnedMcps.length + "M";

      const hotWrap = document.getElementById("hotPocketTags");
      hotWrap.innerHTML =
        [
          ...pinnedMcps.map((m) => '<span class="tag pin">📌 MCP:' + esc(m.id) + "</span>"),
          ...pinnedSkills.map((s) => '<span class="tag pin">📌 ' + esc(s.id) + "</span>")
        ].join("") || '<span style="font-size:12px;color:var(--ink-muted)">点击任意能力右侧 📌 固定到热区</span>';

      document.getElementById("memStrengthBadge").textContent =
        "记忆均值 " + DATA.memoryHealth.overallStrength + "%";
      document.getElementById("clientTags").innerHTML = DATA.detectedClients
        .map((c) => {
          const info = DATA.audit.byClient[c];
          return (
            '<span class="tag">' +
            esc(c) +
            (info ? " (" + info.skillsBefore + "S/" + info.mcpsBefore + "M)" : "") +
            "</span>"
          );
        })
        .join("");
    }

    function renderQuickDropDock() {
      const dock = document.getElementById("quickDropDock");
      dock.innerHTML =
        '<span style="font-size:12px;font-weight:700;color:var(--signal);">快速投递至房间：</span>' +
        DATA.state.rooms
          .map(
            (r) =>
              '<div class="dock-slot" data-drop-room="' +
              r.id +
              '">' +
              esc(r.nameZh) +
              "</div>"
          )
          .join("");
    }

    function selectRoom(roomId) {
      ACTIVE_ROOM = roomId;
      ACTIVE_TAB = "room";
      updateTabButtons();
      renderFloorplanSvg();
      renderRightDrawer();
    }

    function switchTab(tab) {
      ACTIVE_TAB = tab;
      if (tab === "locate" && ACTIVE_JOURNEY_ID) {
        ACTIVE_JOURNEY_ID = null;
        renderRoutePills();
        renderFloorplanSvg();
      }
      updateTabButtons();
      renderRightDrawer();
    }

    function updateTabButtons() {
      document.querySelectorAll(".tab-btn").forEach((b) => {
        b.classList.toggle("active", b.dataset.tab === ACTIVE_TAB);
      });
    }

    function renderRightDrawer() {
      const box = document.getElementById("drawerScroll");
      if (ACTIVE_TAB === "room") renderRoomTab(box);
      else if (ACTIVE_TAB === "memory") renderMemoryTab(box);
      else if (ACTIVE_TAB === "journeys") renderJourneysTab(box);
      else if (ACTIVE_TAB === "review") renderReviewTab(box);
      else if (ACTIVE_TAB === "scout") renderScoutTab(box);
      else if (ACTIVE_TAB === "shield") renderShieldTab(box);
      else renderLocateTab(box);
    }

    function getLinkedPeers(id) {
      return DATA.links
        .filter((l) => l.from === id || l.to === id)
        .map((l) => ({ peer: l.from === id ? l.to : l.from, label: l.label, kind: l.kind }));
    }

    function renderRoomTab(box) {
      const room = DATA.state.rooms.find((r) => r.id === ACTIVE_ROOM) || DATA.state.rooms[0];
      const q = ROOM_FILTER.trim().toLowerCase();
      const rMcps = Object.values(DATA.state.mcpServers)
        .filter((m) => m.room === room.id && (!q || m.id.toLowerCase().includes(q) || (m.description || "").toLowerCase().includes(q)))
        .sort((a, b) => a.id.localeCompare(b.id));
      const rSkills = Object.values(DATA.state.skills)
        .filter((s) => s.room === room.id && (!q || s.id.toLowerCase().includes(q) || s.description.toLowerCase().includes(q)))
        .sort((a, b) => a.id.localeCompare(b.id));

      const linkedSet = new Set(
        HIGHLIGHT_ITEM_ID ? getLinkedPeers(HIGHLIGHT_ITEM_ID).map((x) => x.peer) : []
      );

      let html = "";
      html +=
        '<div style="display:flex;justify-content:space-between;align-items:baseline;margin-bottom:8px;">' +
        '<h3 style="margin:0;font-family:var(--font-display);font-size:18px;">' + esc(room.nameZh) + ' <span style="font-size:12px;color:var(--ink-muted);font-weight:400">' + esc(room.id) + "</span></h3>" +
        '<span style="font-size:12px;color:var(--ink-muted);">按住 ⋮⋮ 拖向左侧平面图或底部投递坞</span>' +
        "</div>";

      // Mnemonic Imagery Plaque
      html +=
        '<div class="mnemonic-plaque">' +
        '<div class="mnemonic-head"><span>🎭 记忆宫殿夸张意象（增强人机双端记忆锚点）</span><button class="mini-btn" onclick="editMnemonic(\\'room\\', \\'' + room.id + '\\')">改写意象</button></div>' +
        '<div class="mnemonic-text">' + esc(room.mnemonic || "暂未设置记忆意象") + "</div>" +
        "</div>";

      html +=
        '<div class="filter-row">' +
        '<input class="input" value="' + esc(ROOM_FILTER) + '" placeholder="筛选当前房间内的 Skill / MCP..." oninput="ROOM_FILTER=this.value;renderRightDrawer()" />' +
        "</div>";

      const renderCap = (kind, item) => {
        const peers = getLinkedPeers(item.id);
        const isLinked = linkedSet.has(item.id) || HIGHLIGHT_ITEM_ID === item.id;
        return (
          '<div class="cap-row ' + (isLinked ? "linked-highlight" : "") + '" data-item-id="' + esc(item.id) + '">' +
            '<div class="cap-top">' +
              '<div class="cap-title-group">' +
                '<span class="drag-handle" onpointerdown="startPhysicalDrag(event, \\'' + esc(item.id) + '\\', \\'' + kind + '\\')" title="按住拖到左侧建筑平面图或底部投递坞">⋮⋮</span>' +
                '<span class="kind-stamp ' + kind + '">' + kind.toUpperCase() + "</span>" +
                '<span class="cap-name" onclick="openCapabilityDetail(\\'' + kind + '\\', \\'' + esc(item.id) + '\\')">' + esc(item.id) + "</span>" +
              "</div>" +
              '<div class="cap-actions">' +
                '<button class="mini-btn" onclick="openTeleportMenu(\\'' + esc(item.id) + '\\')" title="一键搬入其他房间">搬家</button>' +
                '<button class="mini-btn link-btn" onclick="openLinkModal(\\'' + esc(item.id) + '\\')" title="关联记忆连桥">🔗' + peers.length + "</button>" +
                '<button class="mini-btn ' + (item.pinned ? "active-pin" : "") + '" onclick="togglePin(\\'' + esc(item.id) + '\\', ' + !item.pinned + ')" title="切换随身热装">' + (item.pinned ? "热区" : "📌") + "</button>" +
              "</div>" +
            "</div>" +
            (item.description ? '<div class="cap-desc">' + esc(item.description) + "</div>" : "") +
            (item.mnemonic ? '<div class="cap-cue">🎭 口诀：' + esc(item.mnemonic) + "</div>" : "") +
            (peers.length > 0
              ? '<div class="cap-links-bar">' +
                peers
                  .slice(0, 4)
                  .map((p) => '<span class="link-chip" onclick="focusLinkedItem(\\'' + esc(p.peer) + '\\')">⇄ ' + esc(p.peer) + "</span>")
                  .join("") +
                "</div>"
              : "") +
          "</div>"
        );
      };

      html += '<div class="shelf-label"><span>MCP 工具柜</span><span>' + rMcps.length + "</span></div>";
      html += rMcps.length ? rMcps.map((m) => renderCap("mcp", m)).join("") : '<div style="font-size:12px;color:var(--ink-muted);padding:4px 0;">此房间暂无 MCP</div>';

      html += '<div class="shelf-label"><span>Skill 典籍书架</span><span>' + rSkills.length + "</span></div>";
      html += rSkills.length ? rSkills.map((s) => renderCap("skill", s)).join("") : '<div style="font-size:12px;color:var(--ink-muted);padding:4px 0;">此房间暂无 Skill</div>';

      const rMems = (DATA.sharedMemories || [])
        .filter((m) => m.status === "active" && m.room === room.id && (!q || m.title.toLowerCase().includes(q) || m.content.toLowerCase().includes(q)));
      html +=
        '<div class="shelf-label"><span>🧠 跨端记忆卷轴（Obsidian 明文共享）</span><span>' +
        rMems.length +
        ' <button class="mini-btn" style="margin-left:6px;" onclick="openMemoryEditor(null, \\'' + room.id + '\\')">+ 记一条</button></span></div>';
      html += rMems.length
        ? rMems.map((m) => renderMemoryCard(m)).join("")
        : '<div style="font-size:12px;color:var(--ink-muted);padding:4px 0;">此房间暂无跨端记忆。点右侧「+ 记一条」或让任意 Agent 调 palace_remember 自动沉淀。</div>';

      box.innerHTML = html;
    }

    function renderMemoryCard(m) {
      const pct = Math.round((m.strength ?? 1) * 100);
      const tierLabels = { evergreen: "常青铁律", room: "房间经验", project: "项目记忆", episodic: "情景日志" };
      const barColor = pct >= 75 ? "var(--link-stroke)" : pct >= 45 ? "var(--highlight)" : "var(--signal)";
      const preview = (m.content || "").replace(/\s+/g, " ").trim().slice(0, 130);
      return (
        '<div class="cap-row" style="' + (m.status !== "active" ? "opacity:0.65;" : "") + '">' +
          '<div class="cap-top">' +
            '<div class="cap-title-group">' +
              '<span class="kind-stamp ' + (m.tier === "evergreen" ? "mcp" : "skill") + '">' + esc(tierLabels[m.tier] || m.tier) + '</span>' +
              '<span class="cap-name" onclick="openMemoryDetail(\\'' + esc(m.id) + '\\')">' + esc(m.title) + '</span>' +
            '</div>' +
            '<div class="cap-actions">' +
              '<span class="tag">' + esc(m.sourceAgent) + '</span>' +
              (m.status === "active" && m.tier !== "evergreen"
                ? '<button class="mini-btn" onclick="memoryAction(\\'' + esc(m.id) + '\\', \\'promote\\', \\'evergreen\\')" title="晋升为永不衰减常青铁律">⬆常青</button>'
                : "") +
              (m.status === "active"
                ? '<button class="mini-btn" onclick="memoryAction(\\'' + esc(m.id) + '\\', \\'archive\\')">归档</button>'
                : '<button class="mini-btn active-pin" onclick="memoryAction(\\'' + esc(m.id) + '\\', \\'restore\\')">恢复</button>') +
              '<button class="mini-btn" onclick="deleteMemoryUi(\\'' + esc(m.id) + '\\', \\'' + esc(m.title) + '\\')" title="永久删除此记忆文件">🗑️</button>' +
            '</div>' +
          '</div>' +
          '<div class="cap-desc">' + esc(preview) + (m.content.length > 130 ? "…" : "") + '</div>' +
          '<div style="display:flex;align-items:center;gap:8px;margin-top:6px;font-size:11.5px;color:var(--ink-muted);flex-wrap:wrap;">' +
            '<span style="display:inline-flex;align-items:center;gap:4px;">鲜活度 <strong style="color:' + barColor + '">' + pct + '%</strong></span>' +
            '<div style="width:54px;height:5px;background:var(--line);overflow:hidden;"><div style="width:' + pct + '%;height:100%;background:' + barColor + ';"></div></div>' +
            '<span>类型:' + esc(m.kind) + '</span>' +
            (m.projectName ? '<span class="tag">项目:' + esc(m.projectName) + '</span>' : "") +
            (m.room ? '<span class="tag">房间:' + esc(m.room) + '</span>' : "") +
            (m.promoteSuggested ? '<span class="tag pin">✨ 建议晋升</span>' : "") +
            (m.status === "superseded" ? '<span class="tag" style="color:var(--signal)">已被取代→' + esc(m.supersededBy || "") + '</span>' : "") +
            ((m.links || []).slice(0, 3).map((l) => '<span class="link-chip" onclick="openMemoryDetail(\\'' + esc(l) + '\\')">[[' + esc(l) + ']]</span>').join("")) +
          '</div>' +
        '</div>'
      );
    }

    function renderMemoryTab(box) {
      const stats = DATA.sharedMemoryStats || {
        active: 0,
        byTier: { evergreen: 0, room: 0, project: 0, episodic: 0 },
        byAgent: {},
        activeHandovers: 0,
        gitInitialized: false
      };
      const allMems = DATA.sharedMemories || [];
      const agents = Array.from(new Set(allMems.map((m) => m.sourceAgent))).sort();
      const q = MEM_FILTER_QUERY.trim().toLowerCase();

      const filtered = allMems.filter((m) => {
        if (!MEM_INCLUDE_HISTORY && m.status !== "active") return false;
        if (MEM_FILTER_TIER !== "all" && m.tier !== MEM_FILTER_TIER) return false;
        if (MEM_FILTER_AGENT !== "all" && m.sourceAgent !== MEM_FILTER_AGENT) return false;
        if (q && !(m.title.toLowerCase().includes(q) || m.content.toLowerCase().includes(q) || (m.tags || []).join(" ").toLowerCase().includes(q))) {
          return false;
        }
        return true;
      });

      let html =
        '<div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:10px;flex-wrap:wrap;">' +
          '<div><h3 style="margin:0;font-family:var(--font-display);font-size:17px;">🧠 跨 Agent 共享记忆中枢</h3>' +
          '<div style="font-size:11.5px;color:var(--ink-muted);">Obsidian 明文双链 · 10 大客户端实时互通 · 生物抗遗忘与取代链</div></div>' +
          '<button class="btn solid" onclick="openMemoryEditor()">+ 记一条记忆</button>' +
        '</div>' +
        '<div style="display:grid;grid-template-columns:repeat(4,1fr);gap:6px;margin-bottom:10px;">' +
          '<div class="meter-cell"><strong>' + stats.active + '</strong><span>活跃记忆</span></div>' +
          '<div class="meter-cell"><strong style="color:var(--link-stroke)">' + (stats.byTier?.evergreen || 0) + '</strong><span>常青铁律</span></div>' +
          '<div class="meter-cell"><strong style="color:var(--highlight)">' + (stats.activeHandovers || 0) + '</strong><span>项目交接单</span></div>' +
          '<div class="meter-cell"><strong>' + Object.keys(stats.byAgent || {}).length + '</strong><span>协作 Agent</span></div>' +
        '</div>' +
        '<div style="display:flex;gap:6px;margin-bottom:10px;flex-wrap:wrap;">' +
          '<button class="btn" onclick="importLegacyMemoriesUi()">📥 吸纳存量记忆</button>' +
          '<button class="btn" onclick="syncMemoryGitUi()">🔄 Git 一键同步' + (stats.gitInitialized ? " ✓" : "") + '</button>' +
          '<button class="btn" onclick="openMemoryDirUi()">📂 打开 Obsidian 目录</button>' +
        '</div>' +
        '<div class="filter-row" style="flex-wrap:wrap;">' +
          '<input class="input" style="min-width:160px;" value="' + esc(MEM_FILTER_QUERY) + '" placeholder="检索记忆标题、正文、标签..." oninput="MEM_FILTER_QUERY=this.value;renderRightDrawer()" />' +
          '<select class="input" style="max-width:115px;" onchange="MEM_FILTER_TIER=this.value;renderRightDrawer()">' +
            '<option value="all"' + (MEM_FILTER_TIER === "all" ? " selected" : "") + '>全部层级</option>' +
            '<option value="evergreen"' + (MEM_FILTER_TIER === "evergreen" ? " selected" : "") + '>常青铁律</option>' +
            '<option value="room"' + (MEM_FILTER_TIER === "room" ? " selected" : "") + '>房间经验</option>' +
            '<option value="project"' + (MEM_FILTER_TIER === "project" ? " selected" : "") + '>项目交接</option>' +
            '<option value="episodic"' + (MEM_FILTER_TIER === "episodic" ? " selected" : "") + '>情景日志</option>' +
          '</select>' +
          '<select class="input" style="max-width:115px;" onchange="MEM_FILTER_AGENT=this.value;renderRightDrawer()">' +
            '<option value="all"' + (MEM_FILTER_AGENT === "all" ? " selected" : "") + '>全部 Agent</option>' +
            agents.map((a) => '<option value="' + esc(a) + '"' + (MEM_FILTER_AGENT === a ? " selected" : "") + '>' + esc(a) + '</option>').join("") +
          '</select>' +
        '</div>' +
        '<label style="display:inline-flex;align-items:center;gap:6px;font-size:12px;color:var(--ink-muted);margin-bottom:8px;cursor:pointer;">' +
          '<input type="checkbox" ' + (MEM_INCLUDE_HISTORY ? "checked " : "") + 'onchange="MEM_INCLUDE_HISTORY=this.checked;renderRightDrawer()" /> 显示已被取代 / 已归档的历史记忆演变链' +
        '</label>';

      if (filtered.length === 0) {
        html +=
          '<div class="mnemonic-plaque">' +
            '<div class="mnemonic-head"><span>🧠 共享记忆库已就绪</span></div>' +
            '<div class="mnemonic-text">点击上方「+ 记一条记忆」或「📥 吸纳存量记忆」，或在 Antigravity / Claude Code / Codex / DSH 中对话自动沉淀，全客户端即刻共享不遗忘！</div>' +
          '</div>';
      } else {
        html += filtered.map((m) => renderMemoryCard(m)).join("");
      }

      box.innerHTML = html;
    }

    function openMemoryEditor(existingId = null, defaultRoom = "") {
      const m = existingId ? (DATA.sharedMemories || []).find((x) => x.id === existingId) : null;
      const roomOpts = '<option value="">(不绑定特定房间)</option>' +
        DATA.state.rooms.map((r) => '<option value="' + r.id + '"' + ((m?.room || defaultRoom) === r.id ? " selected" : "") + '>' + esc(r.nameZh) + ' (' + r.id + ')</option>').join("");
      openModal(
        m ? "✏️ 编辑跨端记忆：" + m.title : "🧠 新增跨 Agent 共享记忆（Obsidian Markdown）",
        '<div style="display:grid;gap:10px;">' +
          '<input id="memTitle" class="input" placeholder="记忆标题（例如：西门子博途外部源必须 UTF-8 BOM + CRLF）" value="' + esc(m?.title || "") + '" />' +
          '<div style="display:grid;grid-template-columns:1fr 1fr 1fr;gap:8px;">' +
            '<select id="memTier" class="input">' +
              '<option value="evergreen"' + (m?.tier === "evergreen" ? " selected" : "") + '>L0 常青铁律（永不衰减）</option>' +
              '<option value="room"' + ((m?.tier || (defaultRoom ? "room" : "")) === "room" ? " selected" : "") + '>L1 房间领域经验</option>' +
              '<option value="project"' + (m?.tier === "project" ? " selected" : "") + '>L2 项目交接/决策</option>' +
              '<option value="episodic"' + (m?.tier === "episodic" ? " selected" : "") + '>L3 情景日志</option>' +
            '</select>' +
            '<select id="memKind" class="input">' +
              '<option value="rule"' + (m?.kind === "rule" ? " selected" : "") + '>铁律 rule</option>' +
              '<option value="pitfall"' + (m?.kind === "pitfall" ? " selected" : "") + '>踩坑 pitfall</option>' +
              '<option value="decision"' + (m?.kind === "decision" ? " selected" : "") + '>决策 decision</option>' +
              '<option value="handover"' + (m?.kind === "handover" ? " selected" : "") + '>交接 handover</option>' +
              '<option value="preference"' + (m?.kind === "preference" ? " selected" : "") + '>偏好 preference</option>' +
              '<option value="fact"' + (m?.kind === "fact" ? " selected" : "") + '>事实 fact</option>' +
            '</select>' +
            '<select id="memRoom" class="input">' + roomOpts + '</select>' +
          '</div>' +
          '<input id="memTags" class="input" placeholder="标签（逗号分隔，例如：博途, 规范, 避坑）" value="' + esc((m?.tags || []).join(", ")) + '" />' +
          '<textarea id="memContent" class="input" rows="7" placeholder="支持标准 Markdown 与 [[双链]]，保存后所有 10 个 AI 客户端立刻共享可读...">' + esc(m?.content || "") + '</textarea>' +
          '<button class="btn solid" onclick="saveMemoryFromModal(' + (m ? "\\'" + esc(m.id) + "\\'" : "null") + ')">💾 写入共享记忆库</button>' +
        '</div>'
      );
    }

    async function saveMemoryFromModal(existingId) {
      const title = document.getElementById("memTitle").value.trim();
      const content = document.getElementById("memContent").value.trim();
      if (!title || !content) return showToast("请填写标题和正文内容");
      await api("/api/memories", {
        method: "POST",
        body: JSON.stringify({
          id: existingId || undefined,
          title,
          content,
          tier: document.getElementById("memTier").value,
          kind: document.getElementById("memKind").value,
          room: document.getElementById("memRoom").value,
          tags: document.getElementById("memTags").value
        })
      });
      closeModal();
      showToast("✅ 已写入跨端记忆库（全客户端即时生效）");
      await loadData(true);
    }

    function openMemoryDetail(id) {
      const m = (DATA.sharedMemories || []).find((x) => x.id === id);
      if (!m) {
        if (DATA.state.skills[id]) return openCapabilityDetail("skill", id);
        if (DATA.state.mcpServers[id]) return openCapabilityDetail("mcp", id);
        return showToast("未找到记忆或能力：" + id);
      }
      openModal(
        "🧠 " + m.title + "（" + m.id + "）",
        '<div style="display:flex;gap:8px;margin-bottom:10px;flex-wrap:wrap;">' +
          '<button class="btn solid" onclick="openMemoryEditor(\\'' + esc(m.id) + '\\')">✏️ 编辑</button>' +
          (m.status === "active" ? '<button class="btn" onclick="openSupersedeModal(\\'' + esc(m.id) + '\\')">🔄 新决定取代</button>' : "") +
          (m.tier !== "evergreen" ? '<button class="btn" onclick="closeModal();memoryAction(\\'' + esc(m.id) + '\\', \\'promote\\', \\'evergreen\\')">⬆ 晋升常青铁律</button>' : "") +
          (m.status === "active" ? '<button class="btn" onclick="closeModal();memoryAction(\\'' + esc(m.id) + '\\', \\'archive\\')">归档</button>' : '<button class="btn" onclick="closeModal();memoryAction(\\'' + esc(m.id) + '\\', \\'restore\\')">恢复</button>') +
          '<button class="btn" style="color:var(--signal);" onclick="closeModal();deleteMemoryUi(\\'' + esc(m.id) + '\\', \\'' + esc(m.title) + '\\')">🗑️ 永久删除</button>' +
          '<span class="tag">来源: ' + esc(m.sourceAgent) + '</span>' +
          '<span class="tag">召回: ' + (m.recallCount || 0) + ' 次</span>' +
          '<span class="tag">文件: ' + esc(m.relPath) + '</span>' +
        '</div>' +
        '<pre class="code-view">' + esc(m.content) + '</pre>'
      );
    }

    async function memoryAction(id, action, targetTier) {
      await api("/api/memories/action", {
        method: "POST",
        body: JSON.stringify({ id, action, targetTier })
      });
      showToast("已执行记忆治理操作：" + action);
      await loadData(true);
    }

    async function deleteMemoryUi(id, title) {
      if (!confirm("确定永久删除记忆「" + title + "」吗？对应 Markdown 文件将被移除。")) return;
      await api("/api/memories/action", {
        method: "POST",
        body: JSON.stringify({ id, action: "delete" })
      });
      showToast("🗑️ 已永久删除记忆：" + title);
      await loadData(true);
    }

    function openSupersedeModal(oldId) {
      const m = (DATA.sharedMemories || []).find((x) => x.id === oldId);
      if (!m) return;
      openModal(
        "🔄 新决定取代旧记忆（Supersede）：" + m.title,
        '<p style="margin-top:0;font-size:12.5px;color:var(--ink-muted);">旧记忆将自动标为 superseded 并保留在历史链中（不再污染主动召回），新记忆成为唯一生效版本。</p>' +
        '<div style="display:grid;gap:10px;">' +
          '<input id="supTitle" class="input" value="' + esc(m.title) + '（更新版）" />' +
          '<textarea id="supContent" class="input" rows="6" placeholder="输入新的决策/规范/结论...">' + esc(m.content) + '</textarea>' +
          '<button class="btn solid" onclick="submitSupersede(\\'' + esc(oldId) + '\\')">确认取代并生效</button>' +
        '</div>'
      );
    }

    async function submitSupersede(oldId) {
      const replacementTitle = document.getElementById("supTitle").value.trim();
      const replacementContent = document.getElementById("supContent").value.trim();
      if (!replacementContent) return showToast("请填写新记忆内容");
      await api("/api/memories/action", {
        method: "POST",
        body: JSON.stringify({ id: oldId, action: "supersede", replacementTitle, replacementContent })
      });
      closeModal();
      showToast("🔄 已用新记忆取代旧版本（历史演变链已保留）");
      await loadData(true);
    }

    async function importLegacyMemoriesUi() {
      showToast("正在扫描并无损吸纳存量记忆...");
      const rep = await api("/api/memories/import", { method: "POST", body: JSON.stringify({}) });
      showToast("📥 扫描 " + rep.scannedFiles + " 份，新吸纳 " + rep.imported.length + " 条（跳过重复 " + rep.skippedDuplicates + " 条）");
      await loadData(true);
    }

    async function syncMemoryGitUi() {
      showToast("正在执行记忆库 Git 同步...");
      const rep = await api("/api/memories/sync", { method: "POST", body: JSON.stringify({}) });
      showToast("🔄 " + rep.summary);
      await loadData(true);
    }

    async function openMemoryDirUi() {
      const res = await api("/api/memories/open-dir", { method: "POST", body: JSON.stringify({}) });
      showToast("📂 已打开记忆库目录：" + res.opened);
    }

    function renderJourneysTab(box) {
      const journeys = DATA.state.journeys || [];
      const active = journeys.find((j) => j.id === ACTIVE_JOURNEY_ID) || journeys[0];

      let html =
        '<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:12px;">' +
        '<div><h3 style="margin:0;font-family:var(--font-display);font-size:17px;">🧭 确定你的宫殿路线（Journeys）</h3>' +
        '<div style="font-size:12px;color:var(--ink-muted);">AI 可直接调用 palace_walk_route 按路线一站站执行工作流</div></div>' +
        '<button class="btn solid" onclick="openNewJourneyModal()">+ 新建路线</button>' +
        "</div>";

      if (!active) {
        box.innerHTML = html + '<div style="color:var(--ink-muted);font-size:13px;">暂无路线，点击右上角新建。</div>';
        return;
      }

      if (ACTIVE_JOURNEY_ID !== active.id) {
        ACTIVE_JOURNEY_ID = active.id;
        renderRoutePills();
        renderFloorplanSvg();
      }

      html +=
        '<div class="mnemonic-plaque">' +
        '<div class="mnemonic-head"><span>📖 路线串联记忆故事 · ' + esc(active.title) + "</span>" +
        (!active.autoGenerated ? '<button class="mini-btn" onclick="deleteJourney(\\'' + active.id + '\\')">删除</button>' : "") +
        "</div>" +
        '<div class="mnemonic-text">' + esc(active.mnemonicStory) + "</div>" +
        "</div>";

      for (const st of active.stations) {
        const rm = DATA.state.rooms.find((r) => r.id === st.room);
        html +=
          '<div class="station-card">' +
            '<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px;">' +
              '<div><span class="station-step">' + st.step + '</span><strong>' + esc(st.title) + "</strong></div>" +
              '<button class="mini-btn" onclick="selectRoom(\\'' + st.room + '\\')">推门进入 ' + esc(rm ? rm.nameZh : st.room) + "</button>" +
            "</div>" +
            '<div style="font-size:12px;color:var(--highlight);margin-bottom:6px;">🎭 ' + esc(st.mnemonicCue) + "</div>" +
            '<div class="tag-wrap">' +
              st.mcpServers.map((m) => '<span class="tag pin">MCP: ' + esc(m) + "</span>").join("") +
              st.skills.map((s) => '<span class="tag" style="cursor:pointer" onclick="openCapabilityDetail(\\'skill\\', \\'' + esc(s) + '\\')">Skill: ' + esc(s) + "</span>").join("") +
            "</div>" +
          "</div>";
      }
      box.innerHTML = html;
    }

    function renderReviewTab(box) {
      const mh = DATA.memoryHealth;
      const list = mh.dueForReview || [];
      const current = list[DRILL_INDEX % Math.max(1, list.length)];

      let html =
        '<h3 style="margin:0 0 10px;font-family:var(--font-display);font-size:17px;">🎯 重复与复习 · 巡殿召回演练</h3>' +
        '<div class="review-meter">' +
          '<div class="meter-cell"><strong style="color:var(--link-stroke)">' + mh.hotCount + "</strong><span>🔥 黄金热忆</span></div>" +
          '<div class="meter-cell"><strong style="color:var(--highlight)">' + mh.warmCount + "</strong><span>✨ 清晰活跃</span></div>" +
          '<div class="meter-cell"><strong style="color:var(--signal)">' + mh.dustyCount + "</strong><span>🕸️ 尘封待复习</span></div>" +
        "</div>";

      if (!current) {
        box.innerHTML = html + '<div class="drill-card">🎉 全部宫殿记忆都处于健康活跃状态！</div>';
        return;
      }

      const rm = DATA.state.rooms.find((r) => r.id === current.room);
      html +=
        '<div class="drill-card">' +
          '<div style="display:flex;justify-content:space-between;font-size:12px;color:var(--ink-muted);margin-bottom:6px;">' +
            '<span>待复习卡 ' + ((DRILL_INDEX % list.length) + 1) + " / " + list.length + "</span>" +
            '<span>当前牢固度：<strong>' + current.strength + "%</strong></span>" +
          "</div>" +
          '<div style="font-size:15px;font-weight:700;margin-bottom:6px;word-break:keep-all;">[' + current.itemType.toUpperCase() + "] " + esc(current.id) + ' <span style="white-space:nowrap;color:var(--highlight)">· ' + esc(rm ? rm.nameZh : current.room) + "</span></div>" +
          '<div style="font-size:12px;color:var(--ink-muted);margin-bottom:10px;">' + esc(current.reason) + "</div>" +
          '<div style="font-size:12px;margin-bottom:4px;font-weight:600;">输入一句你平时会问 AI 的话，检验记忆宫殿能否 1 步精准召回：</div>' +
          '<div class="filter-row">' +
            '<input id="drillPrompt" class="input" value="' + esc(current.samplePrompt) + '" />' +
            '<button class="btn solid" onclick="runRecallDrill(\\'' + current.itemType + '\\', \\'' + esc(current.id) + '\\')">测试 AI 召回</button>' +
          "</div>" +
          '<div id="drillResult" style="margin-top:8px;font-size:12.5px;">' + (LAST_DRILL_FEEDBACK || "") + "</div>" +
          '<div style="display:flex;gap:8px;margin-top:12px;">' +
            '<button class="btn" onclick="editMnemonic(\\'' + current.itemType + '\\', \\'' + esc(current.id) + '\\')">🎭 补充夸张记忆口诀</button>' +
            '<button class="btn" onclick="LAST_DRILL_FEEDBACK=null;DRILL_INDEX++;renderRightDrawer()">下一张 →</button>' +
          "</div>" +
        "</div>";

      box.innerHTML = html;
    }

    async function runRecallDrill(itemType, itemId) {
      const prompt = document.getElementById("drillPrompt").value.trim();
      const res = await api("/api/review", {
        method: "POST",
        body: JSON.stringify({ itemType, itemId, prompt })
      });
      if (res.aiMatched) {
        LAST_DRILL_FEEDBACK =
          '<div style="color:var(--link-stroke);font-weight:700;">✅ 召回成功！AI 在第 ' +
          res.aiHitRank +
          " 位精准命中（" +
          esc(itemId) +
          "），下次复习间隔已延长至 " +
          res.reviewState.intervalDays +
          " 天（连胜 " +
          res.reviewState.streak +
          " 次）。</div>";
      } else {
        const top = (res.topHits || []).map((h) => h.id).join(", ") || "无";
        LAST_DRILL_FEEDBACK =
          '<div style="color:var(--signal);font-weight:700;">⚠️ 本次未进入 Top-3（当前前排：' +
          esc(top) +
          "）。建议点下方「补充夸张记忆口诀」把你的常用说法写进锚点，立刻提升命中率！</div>";
      }
      DATA = await api("/api/state");
      renderFloorFooter();
      renderRightDrawer();
    }

    function renderLocateTab(box) {
      box.innerHTML =
        '<h3 style="margin:0 0 8px;font-family:var(--font-display);font-size:17px;">🔍 双语混合定位沙盒（同步点亮左侧建筑平面图）</h3>' +
        '<div class="filter-row">' +
          '<input id="locateInput" class="input" placeholder="试试：博途1500梯形图 / 基金排雷 / 口播字幕 / 逆向..." oninput="runLocateSearch()" />' +
          '<button class="btn solid" onclick="runLocateSearch()">定位</button>' +
        "</div>" +
        '<div id="locateResults" style="margin-top:10px;"></div>';
    }

    async function runLocateSearch() {
      const q = (document.getElementById("locateInput")?.value || "").trim();
      const box = document.getElementById("locateResults");
      if (ACTIVE_JOURNEY_ID) {
        ACTIVE_JOURNEY_ID = null;
        renderRoutePills();
      }
      if (!q) {
        SEARCH_LIT_ROOMS.clear();
        renderFloorplanSvg();
        box.innerHTML = "";
        return;
      }
      const data = await api("/api/search?q=" + encodeURIComponent(q));
      SEARCH_LIT_ROOMS = new Set(data.hits.slice(0, 5).map((h) => h.room));
      renderFloorplanSvg();

      if (data.hits.length === 0) {
        box.innerHTML = '<div style="font-size:12.5px;color:var(--ink-muted);">未命中，换个词试试。</div>';
        return;
      }
      box.innerHTML = data.hits
        .map(
          (h) =>
            '<div class="cap-row" style="cursor:pointer" onclick="selectRoom(\\'' + h.room + '\\')">' +
              '<div class="cap-top">' +
                '<div class="cap-title-group"><span class="kind-stamp ' + (h.itemType === "skill" ? "skill" : "mcp") + '">' + h.itemType.toUpperCase() + '</span><strong>' + esc(h.id) + "</strong></div>" +
                '<span class="tag">score ' + h.score + " · " + esc(h.room) + "</span>" +
              "</div>" +
              '<div class="cap-desc">' + esc(h.description) + "</div>" +
            "</div>"
        )
        .join("");
    }

    function renderScoutTab(box) {
      box.innerHTML =
        '<h3 style="margin:0 0 8px;font-family:var(--font-display);font-size:17px;">🧬 GitHub 全网进化侦察兵（Skill + MCP 双栖迭代）</h3>' +
        '<div style="font-size:12px;color:var(--ink-muted);margin-bottom:10px;">实时检索 GitHub 高星 MCP Server 与 Agent Skills（自动复用 gh CLI / GITHUB_TOKEN 避免限流），支持一键收入 Skill 或一键解析登记冷库 MCP（0 启动 Token）。</div>' +
        '<div class="filter-row">' +
          '<input id="scoutInput" class="input" placeholder="例如：Playwright / 飞书 / Blender 3D / Supabase / 西门子 PLC..." onkeydown="if(event.key===\\'Enter\\')runScoutSearch()" />' +
          '<button class="btn solid" onclick="runScoutSearch()">全网侦察</button>' +
        "</div>" +
        '<div id="scoutResults" style="margin-top:10px;"></div>';
    }

    async function runScoutSearch() {
      const q = (document.getElementById("scoutInput")?.value || "").trim();
      const box = document.getElementById("scoutResults");
      if (!q) return;
      box.innerHTML = '<div style="font-size:12.5px;color:var(--ink-muted);">正在并发检索 GitHub 高星 Skill 与 MCP 仓库...</div>';
      try {
        const rep = await api("/api/scout?q=" + encodeURIComponent(q));
        const authLabel = rep.authMode === "gh-cli" ? "🔐 gh 已认证(5000次/时)" : rep.authMode === "env-token" ? "🔐 Token 已认证" : "🌐 匿名模式(限流10次/分)";
        let html =
          '<div class="mnemonic-plaque">' +
            '<div class="mnemonic-head"><span>🧬 进化建议（搜索词：' + esc(rep.searchKeywords) + '）</span><span class="tag">' + authLabel + (rep.cached ? " · 缓存命中" : "") + "</span></div>" +
            '<div class="mnemonic-text">' + esc(rep.evolutionAdvice) + "</div>" +
            (rep.warning ? '<div style="margin-top:6px;font-size:11.5px;color:var(--signal);">⚠️ ' + esc(rep.warning) + "</div>" : "") +
          "</div>";
        if (rep.githubCandidates.length === 0) {
          html += '<div style="font-size:12.5px;color:var(--ink-muted);">未检索到高星候选仓库。</div>';
        } else {
          html += rep.githubCandidates
            .map(
              (c) =>
                '<div class="cap-row">' +
                  '<div class="cap-top">' +
                    '<div class="cap-title-group"><span class="kind-stamp ' + c.kind + '">' + c.kind.toUpperCase() + '</span><a href="' + esc(c.url) + '" target="_blank" style="color:var(--ink);font-weight:700;text-decoration:none;">' + esc(c.fullName) + "</a></div>" +
                    '<div class="cap-actions">' +
                      '<span class="tag">★ ' + c.stars + "</span>" +
                      (c.alreadyInPalace
                        ? '<span class="tag">已拥有</span>'
                        : c.kind === "skill"
                          ? '<button class="mini-btn active-pin" onclick="evolveRepo(\\'' + esc(c.fullName) + '\\', \\'' + esc(c.suggestedRoom) + '\\', \\'skill\\')">收入宫殿</button>'
                          : '<button class="mini-btn" onclick="evolveRepo(\\'' + esc(c.fullName) + '\\', \\'' + esc(c.suggestedRoom) + '\\', \\'mcp\\')">接入冷库MCP</button>') +
                    "</div>" +
                  "</div>" +
                  '<div class="cap-desc">' + esc(c.description || "(无简介)") + "</div>" +
                "</div>"
            )
            .join("");
        }
        box.innerHTML = html;
      } catch (err) {
        box.innerHTML = '<div style="color:var(--signal);font-size:12.5px;">侦察失败：' + esc(err.message) + "</div>";
      }
    }

    async function evolveRepo(repo, room, mode) {
      const label = mode === "mcp" ? "解析并接入冷库 MCP" : "克隆并自动归房 Skill";
      showToast("正在" + label + "：" + repo + "...");
      try {
        const res = await api("/api/evolve", { method: "POST", body: JSON.stringify({ repo, room, mode }) });
        if (res.registeredMcp) {
          showToast("🎉 已接入冷库 MCP：" + res.registeredMcp.id + " → " + res.registeredMcp.room);
        } else {
          showToast("🎉 进化成功！已收入 " + res.importedSkills.length + " 个 Skill");
        }
        await loadData(true);
      } catch (err) {
        showToast("收入失败：" + err.message);
      }
    }

    /* =====================================================================
       Physical Pointer Drag-and-Drop Engine (Ghost Card + Edge Auto-Scroll + Floorplan Drop)
       ===================================================================== */
    function startPhysicalDrag(ev, itemId, kind) {
      ev.preventDefault();
      const sourceRow = document.querySelector('.cap-row[data-item-id="' + CSS.escape(itemId) + '"]');
      if (sourceRow) sourceRow.classList.add("dragging-source");

      const ghost = document.getElementById("dragGhost");
      ghost.textContent = "🏛️ 搬运 [" + kind.toUpperCase() + "] " + itemId;
      ghost.style.display = "block";
      ghost.style.left = (ev.clientX + 14) + "px";
      ghost.style.top = (ev.clientY - 14) + "px";

      document.getElementById("quickDropDock").classList.add("visible");

      DRAG = { itemId, kind, sourceRow, pointerY: ev.clientY, pointerX: ev.clientX, currentDropRoom: null };

      window.addEventListener("pointermove", onPhysicalDragMove);
      window.addEventListener("pointerup", onPhysicalDragEnd);
      startEdgeAutoScrollLoop();
    }

    function onPhysicalDragMove(ev) {
      if (!DRAG) return;
      DRAG.pointerX = ev.clientX;
      DRAG.pointerY = ev.clientY;

      const ghost = document.getElementById("dragGhost");
      ghost.style.left = (ev.clientX + 14) + "px";
      ghost.style.top = (ev.clientY - 14) + "px";

      // Hit-test both SVG floorplan rooms and bottom quick-drop dock
      document.querySelectorAll(".svg-room.drop-target, .dock-slot.over").forEach((el) => {
        el.classList.remove("drop-target", "over");
      });

      const elUnder = document.elementFromPoint(ev.clientX, ev.clientY);
      const dropTarget = elUnder ? elUnder.closest("[data-drop-room]") : null;
      if (dropTarget) {
        const rId = dropTarget.getAttribute("data-drop-room");
        DRAG.currentDropRoom = rId;
        if (dropTarget.classList.contains("svg-room")) dropTarget.classList.add("drop-target");
        else dropTarget.classList.add("over");
      } else {
        DRAG.currentDropRoom = null;
      }
    }

    function startEdgeAutoScrollLoop() {
      const tick = () => {
        if (!DRAG) return;
        const margin = 95;
        const vh = window.innerHeight;
        const scroller = document.getElementById("drawerScroll");
        let dy = 0;
        if (DRAG.pointerY < margin) dy = -Math.ceil((margin - DRAG.pointerY) / 7);
        else if (DRAG.pointerY > vh - margin) dy = Math.ceil((DRAG.pointerY - (vh - margin)) / 7);

        if (dy !== 0) {
          window.scrollBy(0, dy);
          if (scroller) scroller.scrollTop += dy;
        }
        AUTO_SCROLL_RAF = requestAnimationFrame(tick);
      };
      AUTO_SCROLL_RAF = requestAnimationFrame(tick);
    }

    async function onPhysicalDragEnd() {
      if (!DRAG) return;
      const { itemId, sourceRow, currentDropRoom } = DRAG;
      DRAG = null;
      cancelAnimationFrame(AUTO_SCROLL_RAF);
      window.removeEventListener("pointermove", onPhysicalDragMove);
      window.removeEventListener("pointerup", onPhysicalDragEnd);

      if (sourceRow) sourceRow.classList.remove("dragging-source");
      document.getElementById("dragGhost").style.display = "none";
      document.getElementById("quickDropDock").classList.remove("visible");
      document.querySelectorAll(".svg-room.drop-target, .dock-slot.over").forEach((el) => {
        el.classList.remove("drop-target", "over");
      });

      if (currentDropRoom) {
        await moveItem(itemId, currentDropRoom);
      }
    }

    async function moveItem(itemId, roomId) {
      await api("/api/move", { method: "POST", body: JSON.stringify({ id: itemId, room: roomId }) });
      const rm = DATA.state.rooms.find((r) => r.id === roomId);
      showToast("已将 " + itemId + " 移入「" + (rm ? rm.nameZh : roomId) + "」");
      await loadData(true);
    }

    function openTeleportMenu(itemId) {
      const item = DATA.state.skills[itemId] || DATA.state.mcpServers[itemId];
      const currentRoomId = item ? item.room : "";
      const buttons = DATA.state.rooms
        .map((r) => {
          const isCurrent = r.id === currentRoomId;
          return (
            '<button class="btn" ' +
            (isCurrent ? "disabled " : "") +
            'style="text-align:left;padding:10px 12px;" onclick="closeModal();moveItem(\\'' +
            esc(itemId) +
            '\\', \\'' +
            r.id +
            '\\')"><strong>' +
            esc(r.nameZh) +
            '</strong> ' +
            (isCurrent
              ? '<span style="color:var(--highlight);font-size:11.5px;">（当前所在）</span>'
              : '<span style="color:var(--ink-muted);font-size:12px;">(' + r.id + ")</span>") +
            "</button>"
          );
        })
        .join("");
      openModal(
        "一键搬家：选择「" + itemId + "」的目标房间",
        '<div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;">' + buttons + "</div>"
      );
    }

    async function showDoctor() {
      const report = await api("/api/doctor");
      const s = report.summary;
      const header =
        '<div style="display:grid;grid-template-columns:repeat(5,1fr);gap:8px;margin-bottom:14px;">' +
          '<div class="meter-cell"><strong>' + s.skillsChecked + '</strong><span>Skills 正常 (' + s.skillsBroken + ' 缺失)</span></div>' +
          '<div class="meter-cell"><strong>' + s.mcpsChecked + '</strong><span>MCPs (' + s.mcpsBroken + ' 路径异常)</span></div>' +
          '<div class="meter-cell"><strong>' + s.clientsValid + "/" + s.clientsChecked + '</strong><span>客户端配置有效</span></div>' +
          '<div class="meter-cell"><strong>' + (s.memoriesActive ?? 0) + '</strong><span>活跃跨端记忆</span></div>' +
          '<div class="meter-cell"><strong>' + s.backupsAvailable + '</strong><span>可用无损快照</span></div>' +
        "</div>";
      const issuesHtml =
        report.issues.length === 0
          ? '<div style="color:var(--link-stroke);font-weight:700;">✅ 全部检查项健康，未发现失效路径或语法异常！</div>'
          : report.issues
              .map(
                (i) =>
                  '<div class="cap-row">' +
                    '<div><strong style="color:' + (i.severity === "error" ? "var(--signal)" : "var(--highlight)") + '">[' + i.severity.toUpperCase() + "] " + esc(i.target) + "</strong></div>" +
                    '<div style="font-size:12.5px;">' + esc(i.message) + "</div>" +
                    '<div style="font-size:11.5px;color:var(--ink-muted);">建议：' + esc(i.suggestion) + "</div>" +
                  "</div>"
              )
              .join("");
      openModal("🩺 记忆宫殿健康体检（SkillPalace Doctor）", header + issuesHtml);
    }

    async function togglePin(itemId, pinned) {
      await api("/api/pin", { method: "POST", body: JSON.stringify({ id: itemId, pinned }) });
      showToast((pinned ? "已固定到随身热装: " : "已收回记忆宫殿冷库: ") + itemId);
      await loadData(true);
    }

    function focusLinkedItem(peerId) {
      HIGHLIGHT_ITEM_ID = peerId;
      const obj = DATA.state.skills[peerId] || DATA.state.mcpServers[peerId];
      if (obj) ACTIVE_ROOM = obj.room;
      renderFloorplanSvg();
      renderRightDrawer();
    }

    function openLinkModal(itemId) {
      const existing = new Set(getLinkedPeers(itemId).map((x) => x.peer));
      const allTargets = [
        ...Object.values(DATA.state.mcpServers).map((m) => ({ id: m.id, kind: "MCP", room: m.room })),
        ...Object.values(DATA.state.skills).map((s) => ({ id: s.id, kind: "SKILL", room: s.room }))
      ].filter((x) => x.id !== itemId);

      const options = allTargets
        .map((t) => '<option value="' + esc(t.id) + '">[' + t.kind + "] " + esc(t.id) + " (" + t.room + ")</option>")
        .join("");

      const currentHtml = Array.from(existing)
        .map(
          (p) =>
            '<span class="link-chip" onclick="toggleLinkAction(\\'' +
            esc(itemId) +
            '\\', \\'' +
            esc(p) +
            '\\', true)">⇄ ' +
            esc(p) +
            " ✕</span>"
        )
        .join(" ") || '<span style="color:var(--ink-muted)">暂无手动连桥</span>';

      openModal(
        "🔗 关联记忆连桥（Tunnels）：" + itemId,
        '<div style="margin-bottom:12px;">当前关联：' + currentHtml + "</div>" +
        '<div class="filter-row"><select id="linkSelect" class="input">' + options + '</select><button class="btn solid" onclick="toggleLinkAction(\\'' + esc(itemId) + '\\', document.getElementById(\\'linkSelect\\').value, false)">建立连桥</button></div>'
      );
    }

    async function toggleLinkAction(from, to, remove) {
      await api("/api/link", { method: "POST", body: JSON.stringify({ from, to, remove }) });
      HIGHLIGHT_ITEM_ID = from;
      closeModal();
      showToast(remove ? "已移除记忆连桥" : "已建立关联连桥：" + from + " ⇄ " + to);
      await loadData(true);
    }

    function editMnemonic(targetType, id) {
      let current = "";
      if (targetType === "room") {
        current = DATA.state.rooms.find((r) => r.id === id)?.mnemonic || "";
      } else {
        current = (DATA.state.skills[id] || DATA.state.mcpServers[id])?.mnemonic || "";
      }
      openModal(
        "🎭 编辑夸张趣味记忆意象：" + id,
        '<p style="margin-top:0;color:var(--ink-muted);font-size:12.5px;">写一句鲜明、有画面感或带常用触发词的口诀，既帮你过目不忘，也会自动注入双语检索引擎提升 AI 命中率！</p>' +
        '<textarea id="mnemonicInput" class="input" rows="4" style="width:100%;margin-bottom:12px;">' + esc(current) + "</textarea>" +
        '<button class="btn solid" onclick="saveMnemonic(\\'' + targetType + '\\', \\'' + esc(id) + '\\')">保存记忆意象</button>'
      );
    }

    async function saveMnemonic(targetType, id) {
      const mnemonic = document.getElementById("mnemonicInput").value.trim();
      await api("/api/mnemonic", { method: "POST", body: JSON.stringify({ targetType, id, mnemonic }) });
      closeModal();
      showToast("记忆意象已更新并接入检索引擎");
      await loadData(true);
    }

    function openNewJourneyModal() {
      const roomOpts = DATA.state.rooms.map((r) => '<option value="' + r.id + '">' + esc(r.nameZh) + "</option>").join("");
      openModal(
        "🧭 新建自定义宫殿漫游路线",
        '<div style="display:grid;gap:10px;">' +
          '<input id="jTitle" class="input" placeholder="路线名称（例如：PLC 新项目开工四步走）" />' +
          '<input id="jStory" class="input" placeholder="串联记忆故事（例如：先算电流→画图纸→写程序→上屏验收）" />' +
          '<div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;">' +
            '<div><label style="font-size:12px;">第 1 站房间</label><select id="jR1" class="input" style="width:100%">' + roomOpts + "</select></div>" +
            '<div><label style="font-size:12px;">第 1 站任务名</label><input id="jT1" class="input" style="width:100%" value="起始准备" /></div>' +
            '<div><label style="font-size:12px;">第 2 站房间</label><select id="jR2" class="input" style="width:100%">' + roomOpts + "</select></div>" +
            '<div><label style="font-size:12px;">第 2 站任务名</label><input id="jT2" class="input" style="width:100%" value="核心执行" /></div>' +
            '<div><label style="font-size:12px;">第 3 站房间</label><select id="jR3" class="input" style="width:100%">' + roomOpts + "</select></div>" +
            '<div><label style="font-size:12px;">第 3 站任务名</label><input id="jT3" class="input" style="width:100%" value="验收收尾" /></div>' +
          "</div>" +
          '<button class="btn solid" onclick="createCustomJourney()">创建并绘制路线</button>' +
        "</div>"
      );
    }

    async function createCustomJourney() {
      const title = document.getElementById("jTitle").value.trim();
      if (!title) return showToast("请填写路线名称");
      const stations = [
        { title: document.getElementById("jT1").value, room: document.getElementById("jR1").value, skills: [], mcpServers: [], mnemonicCue: "路线第 1 站" },
        { title: document.getElementById("jT2").value, room: document.getElementById("jR2").value, skills: [], mcpServers: [], mnemonicCue: "路线第 2 站" },
        { title: document.getElementById("jT3").value, room: document.getElementById("jR3").value, skills: [], mcpServers: [], mnemonicCue: "路线第 3 站" }
      ];
      const res = await api("/api/journey", {
        method: "POST",
        body: JSON.stringify({ title, mnemonicStory: document.getElementById("jStory").value, stations })
      });
      ACTIVE_JOURNEY_ID = res.journey.id;
      closeModal();
      showToast("新路线已绘制在平面图上！");
      await loadData(true);
    }

    async function deleteJourney(id) {
      await api("/api/journey", { method: "POST", body: JSON.stringify({ deleteId: id }) });
      ACTIVE_JOURNEY_ID = null;
      showToast("已删除自定义路线");
      await loadData(true);
    }

    async function openCapabilityDetail(kind, id) {
      HIGHLIGHT_ITEM_ID = id;
      renderFloorplanSvg();
      if (kind === "skill") {
        const data = await api("/api/skill?id=" + encodeURIComponent(id));
        openModal(
          "📖 Skill 典籍：" + data.name + "（" + data.room + "）",
          '<div style="display:flex;gap:8px;margin-bottom:10px;">' +
            '<button class="btn" onclick="editMnemonic(\\'skill\\', \\'' + esc(id) + '\\')">🎭 编辑夸张口诀</button>' +
            '<button class="btn" onclick="openLinkModal(\\'' + esc(id) + '\\')">🔗 管理关联连桥</button>' +
          "</div>" +
          '<pre class="code-view">' + esc(data.content) + "</pre>"
        );
      } else {
        const m = DATA.state.mcpServers[id];
        openModal(
          "🧰 MCP 工具柜：" + id,
          '<div style="display:flex;gap:8px;margin-bottom:10px;">' +
            '<button class="btn" onclick="editMnemonic(\\'mcp\\', \\'' + esc(id) + '\\')">🎭 编辑夸张口诀</button>' +
            '<button class="btn" onclick="openLinkModal(\\'' + esc(id) + '\\')">🔗 管理关联连桥</button>' +
          "</div>" +
          '<pre class="code-view">' + esc(JSON.stringify(m, null, 2)) + "</pre>"
        );
      }
    }

    async function runScan() {
      showToast("正在重新扫描本机客户端...");
      const res = await api("/api/scan", { method: "POST" });
      showToast("扫描完成：新增 " + res.newlyDiscoveredSkills.length + " Skill / " + res.newlyDiscoveredMcps.length + " MCP");
      await loadData(true);
    }

    async function showMcpSnippet() {
      const snippet = await api("/api/mcp-snippet");
      const jsonText = JSON.stringify(snippet, null, 2);
      openModal(
        "📋 通用 MCP 客户端接入配置（支持 Cherry Studio / Zed / Trae / 任意 MCP 客户端）",
        '<div style="margin-bottom:10px;display:flex;justify-content:space-between;align-items:center;gap:8px;">' +
          '<span style="font-size:12.5px;color:var(--ink-muted);">直接复制下方 JSON 粘贴进客户端的 MCP 配置，即可挂载 SkillPalace 统一网关：</span>' +
          '<button class="btn solid" onclick="copyTextToClipboard(document.getElementById(\\'mcpSnippetPre\\').textContent)">一键复制</button>' +
        "</div>" +
        '<pre class="code-view" id="mcpSnippetPre">' + esc(jsonText) + "</pre>"
      );
    }

    async function copyTextToClipboard(text) {
      try {
        await navigator.clipboard.writeText(text);
        showToast("✅ 已复制到剪贴板！");
      } catch {
        showToast("请手动全选复制上方代码框");
      }
    }

    async function previewApply() {
      const report = await api("/api/apply-preview", { method: "POST" });
      const clientsHtml = (report.clientPreviews || [])
        .map(
          (p) =>
            '<div class="cap-row">' +
              '<strong>' + esc(p.client) + '</strong> · 新增网关: ' + esc((p.mcpsAdded || []).join(", ") || "已挂载") +
              ' · 归档休眠 MCP: ' + (p.mcpsPruned || []).length + ' · 保留热装: ' + (p.mcpsKeptPinned || []).length +
            "</div>"
        )
        .join("");
      openModal(
        "🧪 生效预览（Dry-Run，尚未修改任何文件）",
        '<div style="display:flex;justify-content:space-between;align-items:center;gap:10px;margin-bottom:12px;">' +
          '<div style="font-size:13px;">预计将归档 <strong>' + (report.skillsToVault || []).length + '</strong> 个 Skill（保留 <strong>' + (report.skillsKeptPinned || []).length + '</strong> 个热装），预计每轮省 <strong>-' + report.audit.savedPercent + '%</strong> Token。</div>' +
          '<button class="btn solid" onclick="confirmAndApply()">⚡ 备份并立即生效</button>' +
        "</div>" +
        clientsHtml +
        '<details style="margin-top:10px;"><summary style="cursor:pointer;font-size:12px;color:var(--ink-muted);">展开原始 JSON 预览</summary><pre class="code-view" style="margin-top:6px;">' + esc(JSON.stringify(report, null, 2)) + "</pre></details>"
      );
    }

    async function confirmAndApply() {
      if (!confirm("确认立即生效？系统会先自动创建带时间戳的完整无损备份快照，随时可一键回滚。")) return;
      showToast("正在创建无损快照并同步各客户端...");
      try {
        const res = await api("/api/apply", { method: "POST", body: JSON.stringify({}) });
        closeModal();
        showToast("✅ 生效完成！已创建快照：" + (res.backupId || "OK"));
        await loadData(true);
      } catch (err) {
        showToast("生效失败：" + err.message);
      }
    }

    async function showBackups() {
      const data = await api("/api/backups");
      if (data.backups.length === 0) {
        openModal("⏪ 快照与回滚", "尚未产生快照。执行生效后会自动生成带时间戳完整备份，随时可一键无损回滚。");
        return;
      }
      const listHtml = data.backups
        .map(
          (b) =>
            '<div class="cap-row">' +
              '<div class="cap-top">' +
                '<div><strong>' + esc(b.id) + '</strong> <span class="tag">' + esc(b.reason || "backup") + '</span></div>' +
                '<button class="mini-btn" onclick="restoreSnapshot(\\'' + esc(b.id) + '\\')">⏪ 一键回滚</button>' +
              "</div>" +
              '<div class="cap-desc">时间: ' + esc(b.createdAt) + ' · 备份条目: ' + (b.entries || []).length + ' · 客户端: ' + esc((b.clients || []).join(", ")) + "</div>" +
            "</div>"
        )
        .join("");
      openModal("⏪ 历史无损回滚快照（" + data.backups.length + " 份）", listHtml);
    }

    async function restoreSnapshot(backupId) {
      if (!confirm("确定要无损回滚到快照 " + backupId + " 吗？所有配置和目录将按字节恢复。")) return;
      showToast("正在无损回滚快照 " + backupId + "...");
      try {
        const res = await api("/api/restore", { method: "POST", body: JSON.stringify({ backupId }) });
        closeModal();
        showToast("✅ 已回滚：恢复 " + res.restoredFiles + " 个配置 / " + res.restoredSkills + " 个目录");
        await loadData(true);
      } catch (err) {
        showToast("回滚失败：" + err.message);
      }
    }

    // ═══════════════════════════════════════════════════════════════════════════
    // v3.0 Citadel: Interactive Force-Directed Knowledge Graph + Security/Updater Shield
    // ═══════════════════════════════════════════════════════════════════════════
    let STAGE_MODE = "floorplan";
    let GRAPH_DATA = null;
    let GRAPH_SIM_NODES = [];
    let GRAPH_RAF = null;
    let GRAPH_CAM = { x: 0, y: 0, scale: 1 };
    let GRAPH_HOVER_ID = null;
    let GRAPH_DRAG_NODE = null;
    let GRAPH_PAN_START = null;
    let GRAPH_EVENTS_BOUND = false;

    let SHIELD_AUDIT = null;
    let SHIELD_UPDATES = null;
    let SHIELD_TELEMETRY = null;
    let SHIELD_LOADING = false;

    function setStageMode(mode) {
      STAGE_MODE = mode === "graph" ? "graph" : "floorplan";
      document.getElementById("btnStageFloor").classList.toggle("active", STAGE_MODE === "floorplan");
      document.getElementById("btnStageGraph").classList.toggle("active", STAGE_MODE === "graph");
      document.getElementById("palaceSvg").style.display = STAGE_MODE === "floorplan" ? "block" : "none";
      document.getElementById("graphStage").classList.toggle("active", STAGE_MODE === "graph");
      document.getElementById("routePills").style.display = STAGE_MODE === "floorplan" ? "flex" : "none";
      document.getElementById("floorHeading").textContent =
        STAGE_MODE === "graph"
          ? "全景记忆宫殿知识星图（滚轮缩放 · 拖拽节点 · 点击定位详情）"
          : "宫殿平面图（点击房间推门 · 拖卡片到此即刻搬家）";

      if (STAGE_MODE === "graph") {
        populateGraphRoomFilter();
        void loadKnowledgeGraph(false);
      } else if (GRAPH_RAF) {
        cancelAnimationFrame(GRAPH_RAF);
        GRAPH_RAF = null;
      }
    }

    function populateGraphRoomFilter() {
      const sel = document.getElementById("graphRoomFilter");
      if (!sel || !DATA || sel.options.length > 1) return;
      for (const r of DATA.state.rooms || []) {
        const opt = document.createElement("option");
        opt.value = r.id;
        opt.textContent = r.icon + " " + (r.nameZh || r.name);
        sel.appendChild(opt);
      }
    }

    function resetGraphView() {
      GRAPH_CAM = { x: 0, y: 0, scale: 1 };
      drawKnowledgeGraph();
    }

    async function loadKnowledgeGraph(forceReload) {
      const sel = document.getElementById("graphRoomFilter");
      const room = sel ? sel.value : "all";
      const statsEl = document.getElementById("graphStatsText");
      if (statsEl) statsEl.textContent = "加载知识星图中...";
      try {
        GRAPH_DATA = await api("/api/graph?room=" + encodeURIComponent(room));
        initGraphSimulation(GRAPH_DATA);
        if (statsEl) {
          const st = GRAPH_DATA.stats;
          statsEl.textContent =
            st.totalNodes + " 节点 · " + st.totalEdges + " 关联（WikiLink " + st.wikilinkEdges + " / Supersede " + st.supersedeEdges + "）";
        }
      } catch (err) {
        if (statsEl) statsEl.textContent = "星图加载失败: " + err.message;
      }
    }

    function initGraphSimulation(graph) {
      const canvas = document.getElementById("graphCanvas");
      if (!canvas) return;
      const w = canvas.width;
      const h = canvas.height;
      const cx = w / 2;
      const cy = h / 2;

      const rooms = graph.nodes.filter((n) => n.type === "room");
      const roomPos = {};
      rooms.forEach((r, idx) => {
        const ang = (idx / Math.max(1, rooms.length)) * Math.PI * 2;
        const rad = rooms.length <= 1 ? 0 : 165;
        roomPos[r.rawId] = { x: cx + Math.cos(ang) * rad, y: cy + Math.sin(ang) * rad };
      });

      GRAPH_SIM_NODES = graph.nodes.map((n, idx) => {
        const anchor = n.room && roomPos[n.room] ? roomPos[n.room] : { x: cx, y: cy };
        const jitterR = n.type === "room" ? 0 : 40 + (idx % 7) * 14;
        const jitterA = (idx * 2.39996) % (Math.PI * 2);
        return {
          ...n,
          x: anchor.x + Math.cos(jitterA) * jitterR,
          y: anchor.y + Math.sin(jitterA) * jitterR,
          vx: 0,
          vy: 0,
          radius: n.type === "room" ? 14 : n.type === "memory" ? 9 : n.type === "combo" ? 8 : 6.5
        };
      });

      const byId = new Map(GRAPH_SIM_NODES.map((n) => [n.id, n]));
      // Run 90 warm-up ticks synchronously so the graph opens already beautifully laid out!
      for (let step = 0; step < 90; step++) {
        tickGraphPhysics(GRAPH_SIM_NODES, graph.edges, byId, cx, cy, 0.85);
      }

      bindGraphCanvasEvents(canvas);
      if (GRAPH_RAF) cancelAnimationFrame(GRAPH_RAF);
      let frames = 0;
      function loop() {
        if (STAGE_MODE !== "graph") return;
        if (frames < 120 || GRAPH_DRAG_NODE) {
          tickGraphPhysics(GRAPH_SIM_NODES, graph.edges, byId, cx, cy, 0.65);
          frames++;
        }
        drawKnowledgeGraph();
        if (frames < 120 || GRAPH_DRAG_NODE) {
          GRAPH_RAF = requestAnimationFrame(loop);
        } else {
          GRAPH_RAF = null;
        }
      }
      GRAPH_RAF = requestAnimationFrame(loop);
    }

    function tickGraphPhysics(nodes, edges, byId, cx, cy, damping) {
      const len = nodes.length;
      for (let i = 0; i < len; i++) {
        const a = nodes[i];
        // Gentle pull to center
        a.vx += (cx - a.x) * 0.0018;
        a.vy += (cy - a.y) * 0.0018;
        for (let j = i + 1; j < len; j++) {
          const b = nodes[j];
          let dx = a.x - b.x;
          let dy = a.y - b.y;
          let d2 = dx * dx + dy * dy;
          if (d2 < 1) { dx = 0.5; dy = 0.5; d2 = 1; }
          if (d2 > 32000) continue;
          const force = (a.type === "room" && b.type === "room" ? 2600 : 780) / d2;
          const d = Math.sqrt(d2);
          const fx = (dx / d) * force;
          const fy = (dy / d) * force;
          a.vx += fx; a.vy += fy;
          b.vx -= fx; b.vy -= fy;
        }
      }
      for (const e of edges) {
        const s = byId.get(e.source);
        const t = byId.get(e.target);
        if (!s || !t) continue;
        const dx = t.x - s.x;
        const dy = t.y - s.y;
        const d = Math.sqrt(dx * dx + dy * dy) || 1;
        const ideal = e.type === "belongs" ? 68 : e.type === "supersedes" ? 75 : 95;
        const k = e.type === "belongs" ? 0.032 : 0.02;
        const f = (d - ideal) * k;
        const fx = (dx / d) * f;
        const fy = (dy / d) * f;
        s.vx += fx; s.vy += fy;
        t.vx -= fx; t.vy -= fy;
      }
      for (const n of nodes) {
        if (GRAPH_DRAG_NODE && GRAPH_DRAG_NODE.id === n.id) {
          n.vx = 0; n.vy = 0; continue;
        }
        n.vx *= damping;
        n.vy *= damping;
        n.x += Math.max(-14, Math.min(14, n.vx));
        n.y += Math.max(-14, Math.min(14, n.vy));
      }
    }

    function graphColor(type) {
      if (type === "room") return "#b45309";
      if (type === "skill") return "#0f766e";
      if (type === "mcp") return "#2563eb";
      if (type === "memory") return "#9333ea";
      return "#dc2626";
    }

    function drawKnowledgeGraph() {
      const canvas = document.getElementById("graphCanvas");
      if (!canvas || !GRAPH_DATA) return;
      const ctx = canvas.getContext("2d");
      if (!ctx) return;
      const w = canvas.width;
      const h = canvas.height;
      ctx.clearRect(0, 0, w, h);

      ctx.save();
      ctx.translate(w / 2 + GRAPH_CAM.x, h / 2 + GRAPH_CAM.y);
      ctx.scale(GRAPH_CAM.scale, GRAPH_CAM.scale);
      ctx.translate(-w / 2, -h / 2);

      const byId = new Map(GRAPH_SIM_NODES.map((n) => [n.id, n]));
      const hoverNeighbors = new Set();
      if (GRAPH_HOVER_ID) {
        hoverNeighbors.add(GRAPH_HOVER_ID);
        for (const e of GRAPH_DATA.edges) {
          if (e.source === GRAPH_HOVER_ID) hoverNeighbors.add(e.target);
          if (e.target === GRAPH_HOVER_ID) hoverNeighbors.add(e.source);
        }
      }

      // Draw edges
      for (const e of GRAPH_DATA.edges) {
        const s = byId.get(e.source);
        const t = byId.get(e.target);
        if (!s || !t) continue;
        const lit = !GRAPH_HOVER_ID || (hoverNeighbors.has(s.id) && hoverNeighbors.has(t.id));
        ctx.save();
        ctx.beginPath();
        ctx.moveTo(s.x, s.y);
        ctx.lineTo(t.x, t.y);
        if (e.type === "supersedes") {
          ctx.setLineDash([5, 4]);
          ctx.strokeStyle = lit ? "rgba(220,38,38,0.85)" : "rgba(220,38,38,0.12)";
          ctx.lineWidth = 2;
        } else if (e.type === "wikilink") {
          ctx.strokeStyle = lit ? "rgba(147,51,234,0.75)" : "rgba(147,51,234,0.12)";
          ctx.lineWidth = 1.8;
        } else if (e.type === "tunnel") {
          ctx.strokeStyle = lit ? "rgba(15,118,110,0.7)" : "rgba(15,118,110,0.12)";
          ctx.lineWidth = 1.6;
        } else {
          ctx.strokeStyle = lit ? "rgba(120,113,108,0.38)" : "rgba(120,113,108,0.07)";
          ctx.lineWidth = 1;
        }
        ctx.stroke();
        ctx.restore();
      }

      // Draw nodes
      for (const n of GRAPH_SIM_NODES) {
        const lit = !GRAPH_HOVER_ID || hoverNeighbors.has(n.id);
        ctx.save();
        ctx.globalAlpha = lit ? 1 : 0.18;
        ctx.beginPath();
        ctx.arc(n.x, n.y, n.radius, 0, Math.PI * 2);
        ctx.fillStyle = graphColor(n.type);
        ctx.fill();
        ctx.lineWidth = n.id === GRAPH_HOVER_ID ? 3 : n.pinned ? 2 : 1;
        ctx.strokeStyle = n.id === GRAPH_HOVER_ID ? "#f59e0b" : "#ffffff";
        ctx.stroke();

        const showLabel = n.type === "room" || n.type === "memory" || n.id === GRAPH_HOVER_ID || (GRAPH_HOVER_ID && hoverNeighbors.has(n.id)) || GRAPH_CAM.scale >= 1.35;
        if (showLabel) {
          ctx.font = (n.type === "room" ? "bold 12px " : "11px ") + "sans-serif";
          ctx.fillStyle = "#1f2937";
          const txt = n.label.length > 20 ? n.label.slice(0, 18) + "…" : n.label;
          ctx.fillText(txt, n.x + n.radius + 4, n.y + 4);
        }
        ctx.restore();
      }

      ctx.restore();
    }

    function canvasToWorld(canvas, clientX, clientY) {
      const rect = canvas.getBoundingClientRect();
      const sx = ((clientX - rect.left) / rect.width) * canvas.width;
      const sy = ((clientY - rect.top) / rect.height) * canvas.height;
      const wx = (sx - canvas.width / 2 - GRAPH_CAM.x) / GRAPH_CAM.scale + canvas.width / 2;
      const wy = (sy - canvas.height / 2 - GRAPH_CAM.y) / GRAPH_CAM.scale + canvas.height / 2;
      return { x: wx, y: wy, sx, sy };
    }

    function hitTestGraphNode(wx, wy) {
      for (let i = GRAPH_SIM_NODES.length - 1; i >= 0; i--) {
        const n = GRAPH_SIM_NODES[i];
        const dx = n.x - wx;
        const dy = n.y - wy;
        const r = n.radius + 5;
        if (dx * dx + dy * dy <= r * r) return n;
      }
      return null;
    }

    function bindGraphCanvasEvents(canvas) {
      if (GRAPH_EVENTS_BOUND) return;
      GRAPH_EVENTS_BOUND = true;
      let downPos = null;

      canvas.addEventListener("wheel", (e) => {
        e.preventDefault();
        const factor = e.deltaY < 0 ? 1.12 : 0.89;
        GRAPH_CAM.scale = Math.max(0.35, Math.min(3.5, GRAPH_CAM.scale * factor));
        drawKnowledgeGraph();
      }, { passive: false });

      canvas.addEventListener("mousedown", (e) => {
        const pt = canvasToWorld(canvas, e.clientX, e.clientY);
        downPos = { x: e.clientX, y: e.clientY };
        const hit = hitTestGraphNode(pt.x, pt.y);
        if (hit) {
          GRAPH_DRAG_NODE = hit;
        } else {
          GRAPH_PAN_START = { x: e.clientX - GRAPH_CAM.x, y: e.clientY - GRAPH_CAM.y };
        }
      });

      window.addEventListener("mousemove", (e) => {
        if (STAGE_MODE !== "graph") return;
        const pt = canvasToWorld(canvas, e.clientX, e.clientY);
        if (GRAPH_DRAG_NODE) {
          GRAPH_DRAG_NODE.x = pt.x;
          GRAPH_DRAG_NODE.y = pt.y;
          drawKnowledgeGraph();
          return;
        }
        if (GRAPH_PAN_START) {
          GRAPH_CAM.x = e.clientX - GRAPH_PAN_START.x;
          GRAPH_CAM.y = e.clientY - GRAPH_PAN_START.y;
          drawKnowledgeGraph();
          return;
        }
        const hit = hitTestGraphNode(pt.x, pt.y);
        const nextHover = hit ? hit.id : null;
        if (nextHover !== GRAPH_HOVER_ID) {
          GRAPH_HOVER_ID = nextHover;
          canvas.style.cursor = hit ? "pointer" : "grab";
          drawKnowledgeGraph();
        }
      });

      window.addEventListener("mouseup", (e) => {
        if (STAGE_MODE !== "graph") return;
        const moved = downPos ? Math.hypot(e.clientX - downPos.x, e.clientY - downPos.y) : 99;
        const clickedNode = moved < 6 ? GRAPH_DRAG_NODE : null;
        GRAPH_DRAG_NODE = null;
        GRAPH_PAN_START = null;
        downPos = null;
        if (clickedNode) {
          if (clickedNode.type === "room") {
            ACTIVE_ROOM = clickedNode.rawId;
            switchTab("room");
          } else if (clickedNode.type === "memory") {
            switchTab("memory");
            showToast("🧠 聚焦记忆：" + clickedNode.label);
          } else if (clickedNode.type === "skill") {
            openSkillDetail(clickedNode.rawId);
          } else if (clickedNode.room) {
            ACTIVE_ROOM = clickedNode.room;
            switchTab("room");
            showToast("🔍 已定位至房间 " + clickedNode.room + "：" + clickedNode.label);
          }
        }
      });
    }

    async function renderShieldTab(box) {
      if (!SHIELD_TELEMETRY && !SHIELD_LOADING) {
        SHIELD_LOADING = true;
        box.innerHTML = '<div class="card"><div class="card-title">🛡️ 正在加载 Citadel 安全盾与遥测数据...</div></div>';
        try {
          const [auditRes, teleRes] = await Promise.all([
            api("/api/audit"),
            api("/api/telemetry")
          ]);
          SHIELD_AUDIT = auditRes;
          SHIELD_TELEMETRY = teleRes;
        } catch (err) {
          box.innerHTML = '<div class="card">加载失败：' + esc(err.message) + "</div>";
          SHIELD_LOADING = false;
          return;
        }
        SHIELD_LOADING = false;
      }

      const a = SHIELD_AUDIT;
      const t = SHIELD_TELEMETRY?.telemetry;
      const recs = SHIELD_TELEMETRY?.recommendations || [];
      const u = SHIELD_UPDATES;

      const avgMs = t && t.totalCalls > 0 ? Math.round(t.totalDurationMs / t.totalCalls) : 0;
      const okRate = t && t.totalCalls > 0 ? Math.round((t.totalSuccess / t.totalCalls) * 100) : 100;

      let html = "";

      // 1. Telemetry & Auto-HotPocket Card
      html +=
        '<div class="card">' +
          '<div class="card-title" style="display:flex;justify-content:space-between;align-items:center;">' +
            '<span>📊 实时遥测 & Auto-HotPocket</span>' +
            '<button class="mini-btn" onclick="refreshShieldAll()">刷新</button>' +
          "</div>" +
          '<div class="shield-grid">' +
            '<div class="shield-stat"><div class="s-label">累计省额</div><div class="s-val" style="color:var(--highlight)">~' + ((t?.cumulativeTokensSaved || 0).toLocaleString()) + '</div></div>' +
            '<div class="shield-stat"><div class="s-label">网关调用 / 成功</div><div class="s-val">' + (t?.totalCalls || 0) + ' / ' + okRate + '%</div></div>' +
            '<div class="shield-stat"><div class="s-label">平均延迟</div><div class="s-val">' + avgMs + 'ms</div></div>' +
          "</div>";

      if (recs.length > 0) {
        html += '<div style="font-size:12px;font-weight:700;margin-bottom:6px;">🔥 智能升降级建议（' + recs.length + '）</div>';
        for (const r of recs.slice(0, 6)) {
          const isPromote = r.action === "promote";
          html +=
            '<div class="cap-row">' +
              '<div class="cap-top">' +
                '<div><strong>' + esc(r.id) + '</strong> <span class="tag">' + esc(r.itemType) + '</span></div>' +
                '<button class="mini-btn" onclick="applyHotPocketRec(\\'' + esc(r.itemType) + '\\',\\'' + esc(r.id) + '\\',' + isPromote + ')">' + (isPromote ? "🔥 热装" : "📦 归档") + "</button>" +
              "</div>" +
              '<div class="cap-desc">' + esc(r.reason) + "</div>" +
            "</div>";
        }
      } else {
        html += '<div class="cap-desc">当前随身热装（Hot Pocket）配比健康均衡，暂无需要调整的冗余项。</div>';
      }
      html += "</div>";

      // 2. Citadel Security Shield Card
      html +=
        '<div class="card">' +
          '<div class="card-title" style="display:flex;justify-content:space-between;align-items:center;gap:6px;flex-wrap:wrap;">' +
            '<span>🛡️ 双轨安全盾（防投毒 / BiDi / Rug-Pull 锁）</span>' +
            '<div style="display:flex;gap:5px;">' +
              '<button class="mini-btn" onclick="runUiSecurityAudit(false)">重新扫描</button>' +
              '<button class="mini-btn" onclick="runUiSecurityAudit(true)">📌 锁定工具指纹</button>' +
            "</div>" +
          "</div>";
      if (a) {
        html +=
          '<div class="shield-grid">' +
            '<div class="shield-stat"><div class="s-label">安全评分</div><div class="s-val" style="color:' + (a.safe ? "#15803d" : "#b91c1c") + '">' + (a.safe ? "SAFE" : "RISK " + a.riskScore) + '</div></div>' +
            '<div class="shield-stat"><div class="s-label">已扫描资产</div><div class="s-val">' + a.summary.skillsScanned + 'S / ' + a.summary.mcpsScanned + 'M</div></div>' +
            '<div class="shield-stat"><div class="s-label">SHA-256 指纹锁</div><div class="s-val">' + a.summary.toolsPinned + '</div></div>' +
          "</div>";
        if (a.findings.length === 0) {
          html += '<div class="cap-desc" style="color:#15803d;">✅ 全部 Skill 与 MCP 工具定义干净无高危投毒、无隐写混淆、无 Rug-Pull 漂移。</div>';
        } else {
          for (const f of a.findings.slice(0, 10)) {
            html +=
              '<div class="cap-row">' +
                '<div><span class="sev-badge sev-' + esc(f.severity) + '">' + esc(f.severity) + '</span><strong>' + esc(f.targetId) + '</strong> <span class="tag">' + esc(f.category) + '</span></div>' +
                '<div class="cap-desc">' + esc(f.message) + "</div>" +
              "</div>";
          }
          if (a.findings.length > 10) {
            html += '<div class="cap-desc">另有 ' + (a.findings.length - 10) + ' 条提示，可在终端运行 <code>palace audit --json</code> 查看明细。</div>';
          }
        }
      }
      html += "</div>";

      // 3. Ecosystem Updater Card
      html +=
        '<div class="card">' +
          '<div class="card-title" style="display:flex;justify-content:space-between;align-items:center;gap:6px;flex-wrap:wrap;">' +
            '<span>🔄 全生态防破坏更新中心</span>' +
            '<div style="display:flex;gap:5px;">' +
              '<button class="mini-btn" onclick="checkUiUpdates()">🔍 检查上游更新</button>' +
              (u && u.summary.updateAvailable > 0
                ? '<button class="mini-btn" style="background:var(--accent);color:var(--accent-ink);" onclick="applyUiUpdates()">⚡ 一键安全升级 (' + u.summary.updateAvailable + ')</button>'
                : "") +
            "</div>" +
          "</div>";
      if (!u) {
        html += '<div class="cap-desc">点击「🔍 检查上游更新」将自动扫描 skills.sh 锁文件（跳 LFS 稀疏极速拉取）、本地 Git MCP（自动保护未提交本地魔改）与 NPM MCP 包。</div>';
      } else {
        html +=
          '<div class="cap-desc" style="margin-bottom:8px;">已检查 ' + u.summary.totalChecked + ' 项：最新 ' + u.summary.upToDate + ' · 可升级 ' + u.summary.updateAvailable + ' · 已更新 ' + u.summary.updated + ' · 魔改保护 ' + u.summary.protectedDirty + ' · 异常 ' + u.summary.errors + '</div>';
        const showList = u.items.filter((i) => i.status !== "up-to-date").slice(0, 12);
        if (showList.length === 0) {
          html += '<div class="cap-desc" style="color:#15803d;">✅ 全生态资产已是最新！</div>';
        } else {
          for (const it of showList) {
            const cls = it.status === "protected-dirty" ? "upd-dirty" : it.status === "update-available" ? "upd-avail" : "upd-ok";
            html +=
              '<div class="cap-row">' +
                '<div><span class="sev-badge ' + cls + '">' + esc(it.status) + '</span><strong>' + esc(it.name) + '</strong> <span class="tag">' + esc(it.kind) + '</span></div>' +
                '<div class="cap-desc">' + esc(it.message) + "</div>" +
              "</div>";
          }
        }
      }
      html += "</div>";

      // 4. Doctor Self-Heal Card
      html +=
        '<div class="card">' +
          '<div class="card-title" style="display:flex;justify-content:space-between;align-items:center;">' +
            '<span>🩺 自愈医生（Doctor --fix）</span>' +
            '<button class="mini-btn" onclick="runUiDoctorFix()">🛠️ 带快照一键自愈</button>' +
          "</div>" +
          '<div class="cap-desc">自动备份后清理重复规则块、对齐冷库索引、软禁用失效幽灵 MCP 路径并补齐记忆目录，绝不破坏你的本地配置文件。</div>' +
        "</div>";

      box.innerHTML = html;
    }

    async function refreshShieldAll() {
      SHIELD_AUDIT = null;
      SHIELD_TELEMETRY = null;
      renderRightDrawer();
    }

    async function runUiSecurityAudit(pin) {
      showToast(pin ? "正在扫描并更新 SHA-256 工具指纹锁..." : "正在运行双轨安全盾全量扫描...");
      try {
        SHIELD_AUDIT = await api(pin ? "/api/audit/pin" : "/api/audit", pin ? { method: "POST", body: "{}" } : undefined);
        showToast(pin ? "✅ 工具指纹锁已更新（" + SHIELD_AUDIT.summary.toolsPinned + " 项）" : "✅ 安全扫描完成");
        renderRightDrawer();
      } catch (err) {
        showToast("安全扫描失败：" + err.message);
      }
    }

    async function checkUiUpdates() {
      showToast("正在检查 skills.sh / Git MCP / NPM 上游更新...");
      try {
        SHIELD_UPDATES = await api("/api/updates");
        showToast("✅ 更新检测完成：发现 " + SHIELD_UPDATES.summary.updateAvailable + " 项可升级，" + SHIELD_UPDATES.summary.protectedDirty + " 项本地魔改已保护");
        renderRightDrawer();
      } catch (err) {
        showToast("更新检测失败：" + err.message);
      }
    }

    async function applyUiUpdates() {
      if (!confirm("确认一键升级全部可更新项？系统会先自动创建回滚快照，并自动跳过所有本地魔改（Dirty）仓库。")) return;
      showToast("正在安全拉取并原地同步更新...");
      try {
        SHIELD_UPDATES = await api("/api/updates/apply", { method: "POST", body: JSON.stringify({}) });
        showToast("✅ 升级完成：已更新 " + SHIELD_UPDATES.summary.updated + " 项（快照：" + (SHIELD_UPDATES.backupId || "OK") + "）");
        await loadData(true);
        renderRightDrawer();
      } catch (err) {
        showToast("升级失败：" + err.message);
      }
    }

    async function applyHotPocketRec(itemType, id, pin) {
      try {
        await api("/api/pin", { method: "POST", body: JSON.stringify({ itemType, id, pin }) });
        showToast((pin ? "🔥 已热装 " : "📦 已归档冷库 ") + id);
        SHIELD_TELEMETRY = await api("/api/telemetry");
        await loadData(true);
        renderRightDrawer();
      } catch (err) {
        showToast("操作失败：" + err.message);
      }
    }

    async function runUiDoctorFix() {
      if (!confirm("确认运行带快照的一键安全自愈？")) return;
      showToast("正在创建快照并执行自愈...");
      try {
        const res = await api("/api/doctor/fix", { method: "POST", body: JSON.stringify({ dryRun: false }) });
        showToast("✅ 自愈完成：执行 " + res.actions.length + " 项修复（快照：" + (res.backupId || "无改动") + "）");
        await loadData(true);
        renderRightDrawer();
      } catch (err) {
        showToast("自愈失败：" + err.message);
      }
    }

    loadData(false);
  </script>
</body>
</html>`;
}
