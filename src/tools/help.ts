// Keyboard & gesture cheat sheet (the "?" button / ? key).
const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform);
const CMD = isMac ? '⌘' : 'Ctrl';
const ALT = isMac ? '⌥' : 'Alt';

const SECTIONS: [string, [string, string][]][] = [
  ['Tools', [
    ['V', 'Select and reshape'],
    ['P', 'Pen: draw a lead line'],
    ['O', 'Circle'],
    ['T', 'Teardrop'],
    ['L', 'Check buildability: mark pieces too small or thin to cut, loose line ends, and hinge lines (straight lead across the whole panel, which lets it fold)'],
  ]],
  ['Select tool', [
    ['Click', 'Select a pane, line, or anchor'],
    ['Shift-click', 'Add to / remove from selection'],
    ['Drag a pane', 'Move it: its bounding lines move, and lines attached to them follow'],
    ['Shift-drag a pane, or drag outside the glass', 'Marquee: selects anchors (or pane centres if no anchors)'],
    ['Drag anchor', 'Move it (all selected anchors move together)'],
    ['Drag line end onto a line', 'Attach it; attached ends slide along their host, pull away to detach'],
    [`${ALT}-drag line end`, 'Detach and place freely (no snapping while ' + ALT + ' is held)'],
    [`${ALT}-drag anchor`, 'Pull out new smooth handles'],
    ['Drag handle', 'Adjust curve (smooth anchors stay smooth)'],
    [`${ALT}-drag handle`, 'Break into a corner'],
    ['Drag a line', 'Bend it so it passes through the cursor'],
    [`${ALT}-drag a line`, 'Move the whole line'],
    [`${CMD}-drag anywhere`, 'Soft drag: pull everything nearby with smooth falloff'],
    ['[  ]', 'Shrink / grow soft-drag radius (also wheel while soft-dragging)'],
    ['Shift while dragging', 'Constrain to 45°'],
    ['Arrow keys', 'Nudge selection 1/16″ (Shift: 1/2″)'],
    ['1–9, 0', 'Assign selected panes to palette slot 1–9, 10'],
    [`${CMD}-D`, 'Duplicate selected lines'],
    ['Delete / Backspace', 'Delete selected anchors or lines'],
    ['Esc', 'Cancel drag / clear selection / stop painting'],
  ]],
  ['Pen tool', [
    ['Click', 'Corner point'],
    ['Click-drag', 'Smooth point with handles'],
    ['Click a line or the frame', 'Start or end attached to it (ends the line)'],
    [`${ALT}-click`, 'Place without snapping'],
    ['Click first point', 'Close the shape'],
    ['Click last point / double-click / Enter / Esc', 'Finish'],
    ['Backspace', 'Remove last point'],
    ['Click a selected line', 'Insert an anchor into it'],
  ]],
  ['Circle / teardrop', [
    ['Drag', 'Draw in a box'],
    ['Shift', 'Keep proportions'],
    [ALT, 'Draw from centre'],
    ['Click', 'Drop a default-size shape'],
  ]],
  ['View', [
    ['Space-drag / middle-drag / wheel', 'Pan'],
    [`${CMD}-wheel / pinch`, 'Zoom'],
    [`${CMD}-0`, 'Fit to window'],
    ['M', 'Toggle schematic / realistic'],
    ['N', 'Show slot numbers on panes'],
    ['R', 'Show / hide the reference image (Reference menu, or drop an image)'],
    ['G', 'Inch grid'],
    [`${CMD}-Z / Shift-${CMD}-Z`, 'Undo / redo'],
    ['?', 'This help'],
  ]],
];

let dialog: HTMLDialogElement | null = null;

/** Real keys get key caps; mouse gestures ("Drag a line") stay as plain text. */
function keyOrGesture(x: string): string {
  return /\s/.test(x.trim()) && x.trim() !== '[  ]' ? `<span class="gesture">${x}</span>` : `<kbd>${x}</kbd>`;
}

export function installHelp(host: HTMLElement) {
  const btn = document.createElement('button');
  btn.id = 'btn-help';
  btn.textContent = '?';
  btn.title = 'Keyboard & mouse cheat sheet (?)';
  btn.addEventListener('click', toggleHelp);
  host.appendChild(btn);

  dialog = document.createElement('dialog');
  dialog.className = 'help-dialog';
  dialog.innerHTML = `<header><h2>Keys and gestures</h2><button class="close" aria-label="Close">×</button></header>
    <div class="help-cols">${SECTIONS.map(([title, rows]) => `<section><h3>${title}</h3><dl>${rows
      .map(([k, v]) => `<dt>${k.split(' / ').map(keyOrGesture).join(' or ')}</dt><dd>${v}</dd>`).join('')}</dl></section>`).join('')}</div>`;
  dialog.querySelector('.close')!.addEventListener('click', () => dialog!.close());
  dialog.addEventListener('click', (e) => { if (e.target === dialog) dialog!.close(); });
  document.body.appendChild(dialog);
}

export function toggleHelp() {
  if (!dialog) return;
  if (dialog.open) dialog.close(); else dialog.showModal();
}

export function helpOpen() { return !!dialog?.open; }
