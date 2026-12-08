// 各頁面的圖示（24×24 的 SVG 路徑）與主題色：頁面標題列用它和左側選單保持一致
export const NAV_ICONS = {
  dashboard: 'M4 4h6.5v6.5H4zM13.5 4H20v6.5h-6.5zM4 13.5h6.5V20H4zM13.5 13.5H20V20h-6.5z',
  inbound: 'M12 3.5v10M7.5 9 12 13.5 16.5 9M4 14.5v3a2.5 2.5 0 0 0 2.5 2.5h11a2.5 2.5 0 0 0 2.5-2.5v-3',
  outbound: 'M12 13.5v-10M7.5 8 12 3.5 16.5 8M4 14.5v3a2.5 2.5 0 0 0 2.5 2.5h11a2.5 2.5 0 0 0 2.5-2.5v-3',
  inventory: 'M12 3 3.5 7.5 12 12l8.5-4.5zM3.5 12 12 16.5l8.5-4.5M3.5 16.5 12 21l8.5-4.5',
  shipments: 'M2.5 6h11v9.5h-11zM13.5 9h3.8l3.2 3.4v3.1h-7M5.1 17.6a1.9 1.9 0 1 0 3.8 0a1.9 1.9 0 1 0-3.8 0M14.6 17.6a1.9 1.9 0 1 0 3.8 0a1.9 1.9 0 1 0-3.8 0',
  logs: 'M8.5 6.5h11M8.5 12h11M8.5 17.5h11M4.5 6.5h.01M4.5 12h.01M4.5 17.5h.01',
}

export const NAV_TONES = {
  dashboard: 'slate',
  inbound: 'go',
  outbound: 'accent',
  inventory: 'violet',
  shipments: 'accent',
  logs: 'amber',
}
