/**
 * Proveedor biométrico.
 * La demo usa un proveedor SIMULADO, claramente identificado en la interfaz.
 * Para producción se implementa la misma interfaz con Amazon Rekognition Face Liveness
 * (CreateFaceLivenessSession + CompareFaces) u otro proveedor.
 */
/** Similitud mínima (%) para considerar que el rostro coincide con la foto registrada. */
export const FACE_MATCH_THRESHOLD = 80;

export type BioOutcome = 'APROBADO' | 'FALLIDO' | 'SOSPECHOSO';

export interface FaceVerification {
  faceResult: BioOutcome;
  faceScore: number; // 0–100 similitud
  livenessResult: BioOutcome;
  provider: string;
  reason?: string;
}

export interface BiometricProvider {
  name: string;
  verify(input: { employeeId: string; selfieRef?: string; simulate?: BioOutcome; livenessSimulate?: BioOutcome }): Promise<FaceVerification>;
}

export const simulatedProvider: BiometricProvider = {
  name: 'SIMULADO',
  async verify({ simulate = 'APROBADO', livenessSimulate }) {
    const liveness = livenessSimulate ?? (simulate === 'SOSPECHOSO' ? 'SOSPECHOSO' : 'APROBADO');
    if (simulate === 'APROBADO') {
      return { faceResult: 'APROBADO', faceScore: 96 + Math.round(Math.random() * 3), livenessResult: liveness, provider: 'SIMULADO' };
    }
    if (simulate === 'FALLIDO') {
      return {
        faceResult: 'FALLIDO', faceScore: 41 + Math.round(Math.random() * 10), livenessResult: liveness, provider: 'SIMULADO',
        reason: 'No se pudo confirmar la identidad (posible mala iluminación o cámara obstruida).',
      };
    }
    return {
      faceResult: 'SOSPECHOSO', faceScore: 68 + Math.round(Math.random() * 6), livenessResult: liveness, provider: 'SIMULADO',
      reason: 'La prueba de vida detectó características de una imagen reproducida (foto o pantalla).',
    };
  },
};

export function getBiometricProvider(_name?: string): BiometricProvider {
  // Punto de extensión: devolver el proveedor configurado para la empresa.
  return simulatedProvider;
}
