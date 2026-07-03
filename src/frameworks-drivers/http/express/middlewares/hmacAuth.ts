import { Request, Response, NextFunction } from 'express';
import { createHmac, timingSafeEqual } from 'crypto';

// Janela de tolerância de tempo (5 minutos em milissegundos)
const TIMESTAMP_TOLERANCE_MS = 5 * 60 * 1000;

export function hmacAuth(req: Request, res: Response, next: NextFunction): void {
  // Leitura lazy: garante que dotenv já foi carregado antes de ler a env var
  const HMAC_SECRET = process.env.HMAC_SECRET || 'pos_secret_key';
  const reqLogger = (req as any).logger;

  const signature = req.headers['x-signature'] as string;
  const timestamp = req.headers['x-timestamp'] as string;

  // 1. Verificar presença obrigatória dos cabeçalhos
  if (!signature || !timestamp) {
    reqLogger?.warn({ headers: { 'x-signature': !!signature, 'x-timestamp': !!timestamp } },
      'Cabeçalhos de segurança ausentes.');
    res.status(401).json({
      error: 'Unauthorized',
      message: 'Os cabeçalhos X-Signature e X-Timestamp são obrigatórios.'
    });
    return;
  }

  // 2. Validar que o timestamp é numérico
  const timestampMs = Number(timestamp);
  if (isNaN(timestampMs)) {
    reqLogger?.warn({ timestamp }, 'Timestamp inválido (não numérico).');
    res.status(401).json({
      error: 'Unauthorized',
      message: 'O cabeçalho X-Timestamp deve ser um número em milissegundos (Unix epoch).'
    });
    return;
  }

  // 3. Validar janela de tempo (prevenção de replay attack)
  const now = Date.now();
  const diff = Math.abs(now - timestampMs);
  if (diff > TIMESTAMP_TOLERANCE_MS) {
    reqLogger?.warn({ timestampMs, now, diffMs: diff },
      'Requisição expirada: possível replay attack detectado.');
    res.status(401).json({
      error: 'Unauthorized',
      message: 'Requisição expirada. O X-Timestamp está fora da janela de 5 minutos.'
    });
    return;
  }

  // 4. Gerar assinatura esperada e comparar de forma segura (evita timing attacks)
  // Payload assinado: timestamp + "." + corpo da requisição em JSON
  const rawBody = JSON.stringify(req.body);
  const payload = `${timestamp}.${rawBody}`;

  const expectedSignature = createHmac('sha256', HMAC_SECRET)
    .update(payload)
    .digest('hex');

  let signaturesMatch: boolean;
  try {
    // timingSafeEqual previne timing attacks comparando os buffers em tempo constante
    signaturesMatch = timingSafeEqual(
      Buffer.from(signature, 'hex'),
      Buffer.from(expectedSignature, 'hex')
    );
  } catch {
    // Buffers de tamanhos diferentes ou formato inválido
    signaturesMatch = false;
  }

  if (!signaturesMatch) {
    reqLogger?.warn('Assinatura HMAC inválida.');
    res.status(401).json({
      error: 'Unauthorized',
      message: 'Assinatura HMAC inválida. Verifique o cabeçalho X-Signature.'
    });
    return;
  }

  reqLogger?.debug({ timestamp }, 'Assinatura HMAC validada com sucesso.');
  next();
}
