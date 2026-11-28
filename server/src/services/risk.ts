/**
 * Motor de riesgo (versión demo).
 * Combina señales independientes. Ninguna señal aislada se considera prueba de fraude:
 * el resultado es un puntaje que deriva el caso a revisión humana.
 */
export interface RiskSignal {
  code: string;
  label: string;
  weight: number;
}

export const SIGNALS: Record<string, Omit<RiskSignal, 'code'>> = {
  MOCK_LOCATION: { label: 'App de ubicación simulada detectada', weight: 35 },
  ROOTED: { label: 'Dispositivo con root / jailbreak', weight: 20 },
  EMULATOR: { label: 'Ejecución en emulador', weight: 30 },
  INTEGRITY_FAIL: { label: 'Verificación de integridad fallida', weight: 20 },
  IMPOSSIBLE_JUMP: { label: 'Desplazamiento físicamente imposible', weight: 30 },
  STATIC_SIGNAL: { label: 'Señal GPS demasiado estática', weight: 10 },
  LOW_ACCURACY: { label: 'Precisión GPS baja', weight: 8 },
  NEW_DEVICE: { label: 'Cambio de dispositivo', weight: 10 },
  VPN_IP: { label: 'IP asociada a VPN (señal secundaria)', weight: 5 },
  OUTSIDE_GEOFENCE: { label: 'Ubicación fuera de la geocerca', weight: 20 },
  FACE_FAILED: { label: 'Rostro no coincide con el enrolado', weight: 20 },
  FACE_SUSPICIOUS: { label: 'Coincidencia facial dudosa', weight: 25 },
  LIVENESS_FAILED: { label: 'Prueba de vida no superada', weight: 30 },
  WIFI_MATCH: { label: 'Conectado a Wi-Fi autorizado de la sede', weight: -10 },
  BEACON_MATCH: { label: 'Baliza Bluetooth de la sede detectada', weight: -15 },
};

export function signal(code: keyof typeof SIGNALS): RiskSignal {
  return { code, ...SIGNALS[code] };
}

export function scoreRisk(signals: RiskSignal[]) {
  const score = Math.max(0, Math.min(100, signals.reduce((a, s) => a + s.weight, 0)));
  const level = score >= 60 ? 'ALTO' : score >= 30 ? 'MEDIO' : 'BAJO';
  return { score, level };
}
