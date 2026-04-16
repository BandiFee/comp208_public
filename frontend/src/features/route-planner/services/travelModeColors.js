const MODE_STROKE_COLORS = {
  DRIVING: '#1a73e8',
  WALKING: '#34a853',
  BICYCLING: '#f9ab00',
  TRANSIT: '#a142f4',
  FLIGHT: '#d93025',
  TRAIN: '#1e8e3e'
}

export const getModeStrokeColor = (mode) => {
  if (!mode) return '#5f6368'
  return MODE_STROKE_COLORS[mode] || '#5f6368'
}
