export function getChartTooltipStyle(resolvedTheme: 'light' | 'dark') {
  const isDark = resolvedTheme === 'dark';
  return {
    contentStyle: {
      backgroundColor: isDark ? '#121826' : '#ffffff',
      borderColor: isDark ? '#33415e' : '#cbd5e1',
      borderRadius: '0.85rem',
      color: isDark ? '#f8fafc' : '#0f172a',
      boxShadow: isDark ? '0 10px 25px rgba(0, 0, 0, 0.55)' : '0 10px 25px rgba(15, 23, 42, 0.1)',
      fontSize: '12px',
      fontWeight: 600,
    },
    itemStyle: {
      color: isDark ? '#e2e8f0' : '#1e293b',
    },
    labelStyle: {
      color: isDark ? '#94a3b8' : '#475569',
      marginBottom: '4px',
      fontWeight: 700,
    },
  };
}
