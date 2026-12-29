import { state } from './state.js';
import { el, clearNode, isStrictIsoDate, formatDisplayDate } from './ui.js';

const MONTHS = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December'
];

export function initCalendar(onDateChange) {
  const popup = document.getElementById('calendarPopup');
  const btnPicker = document.getElementById('btnDatePicker');
  const btnAll = document.getElementById('btnAllDates');

  function renderGrid() {
    document.getElementById('calMonthTitle').textContent = `${MONTHS[state.calViewMonth]} ${state.calViewYear}`;
    const grid = document.getElementById('calDaysGrid');
    clearNode(grid);

    const firstDay = new Date(state.calViewYear, state.calViewMonth, 1);
    const offset = (firstDay.getDay() + 6) % 7;
    const days = new Date(state.calViewYear, state.calViewMonth + 1, 0).getDate();

    for (let i = 0; i < offset; i++) {
      grid.appendChild(el('div'));
    }
    for (let d = 1; d <= days; d++) {
      const iso = `${state.calViewYear}-${String(state.calViewMonth + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
      const isSelected = state.selectedDateIso === iso;
      const isToday = state.serverTodayIso === iso;
      const hasData = state.availableDates.has(iso);
      const cls = `cal-day${isSelected ? ' selected' : ''}${isToday ? ' today' : ''}`;
      const btn = el('button', {
        type: 'button',
        className: cls,
        'aria-label': iso,
        onClick: () => {
          state.selectedDateIso = iso;
          updateDateButtons();
          closePopup();
          onDateChange();
        }
      }, [
        el('span', { textContent: String(d) }),
        hasData ? el('span', { className: 'cal-dot' }) : null
      ]);
      grid.appendChild(btn);
    }
  }

  function closePopup() {
    popup.classList.add('hidden');
    btnPicker.setAttribute('aria-expanded', 'false');
  }

  btnPicker.addEventListener('click', (e) => {
    e.stopPropagation();
    if (popup.classList.contains('hidden')) {
      const ref = isStrictIsoDate(state.selectedDateIso) ? state.selectedDateIso : state.serverTodayIso;
      if (isStrictIsoDate(ref)) {
        const [y, m] = ref.split('-').map(Number);
        state.calViewYear = y;
        state.calViewMonth = m - 1;
      }
      renderGrid();
      popup.classList.remove('hidden');
      btnPicker.setAttribute('aria-expanded', 'true');
    } else {
      closePopup();
    }
  });

  popup.addEventListener('click', (e) => e.stopPropagation());
  document.addEventListener('click', closePopup);
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') closePopup();
  });

  document.getElementById('calPrevBtn').addEventListener('click', () => {
    state.calViewMonth--;
    if (state.calViewMonth < 0) { state.calViewMonth = 11; state.calViewYear--; }
    renderGrid();
  });
  document.getElementById('calNextBtn').addEventListener('click', () => {
    state.calViewMonth++;
    if (state.calViewMonth > 11) { state.calViewMonth = 0; state.calViewYear++; }
    renderGrid();
  });
  document.getElementById('calTodayBtn').addEventListener('click', () => {
    state.selectedDateIso = isStrictIsoDate(state.serverTodayIso) ? state.serverTodayIso : '';
    updateDateButtons();
    closePopup();
    onDateChange();
  });
  btnAll.addEventListener('click', () => {
    state.selectedDateIso = 'ALL';
    updateDateButtons();
    closePopup();
    onDateChange();
  });
}

export function updateDateButtons() {
  const lbl = document.getElementById('selectedDateLabel');
  const btnAll = document.getElementById('btnAllDates');
  if (state.selectedDateIso === 'ALL') {
    lbl.textContent = isStrictIsoDate(state.serverTodayIso) ? formatDisplayDate(state.serverTodayIso) : 'Select Date';
    btnAll.classList.add('btn-active-pill');
  } else {
    lbl.textContent = formatDisplayDate(state.selectedDateIso || state.serverTodayIso);
    btnAll.classList.remove('btn-active-pill');
  }
}
