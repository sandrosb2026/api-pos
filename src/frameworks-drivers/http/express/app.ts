import express, { Express } from 'express';
import cors from 'cors';
import { Router } from 'express';
import swaggerUi from 'swagger-ui-express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { randomUUID, createHmac } from 'crypto';
import { logger } from '../../logger/Logger.js';
import { hmacAuth } from './middlewares/hmacAuth.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const swaggerDocument = JSON.parse(
  fs.readFileSync(path.join(__dirname, 'swagger.json'), 'utf8')
);

export function createExpressApp(transactionRouter: Router): Express {
  const app = express();

  // Middlewares essenciais
  app.use(cors());
  app.use(express.json());

  // Middleware para Correlation ID obrigatório
  app.use((req, res, next) => {
    const headerName = 'x-correlation-id';
    // Lê do cabeçalho ou gera um novo UUID
    const correlationId = (req.headers[headerName] || req.headers['x-request-id'] || randomUUID()) as string;
    
    // Normaliza nos cabeçalhos da requisição e adiciona na resposta
    req.headers[headerName] = correlationId;
    res.setHeader('X-Correlation-ID', correlationId);

    // Cria um logger filho com o correlationId injetado
    const requestLogger = logger.child({ correlationId });
    (req as any).logger = requestLogger;

    next();
  });

  // Configuração da Documentação do Swagger UI
  app.use('/docs', swaggerUi.serve, swaggerUi.setup(swaggerDocument));

  // Middleware de logging de requisições estruturado utilizando o child logger
  app.use((req, res, next) => {
    const startTime = Date.now();
    const reqLogger = (req as any).logger || logger;

    // Interceptar a resposta para logar o payload de saída
    const originalSend = res.send;
    let responseBody: any;

    res.send = function (body) {
      responseBody = body;
      return originalSend.apply(this, arguments as any);
    };

    res.on('finish', () => {
      const duration = Date.now() - startTime;
      const hasReqBody = req.body && Object.keys(req.body).length > 0;
      
      let parsedResponse = responseBody;
      try {
        if (typeof responseBody === 'string') {
          parsedResponse = JSON.parse(responseBody);
        }
      } catch (e) {
        // Ignorar falha de parse, deixa como string
      }
      
      reqLogger.info({
        method: req.method,
        url: req.originalUrl,
        statusCode: res.statusCode,
        statusMessage: res.statusMessage,
        durationMs: duration,
        ip: req.ip,
        headers: req.headers,
        ...(hasReqBody ? { requestPayload: req.body } : {}),
        ...(parsedResponse ? { responsePayload: parsedResponse } : {})
      }, 'HTTP Request processed');
    });
    next();
  });

  // Probe de saúde (Health Checks) para múltiplos containers (PODs)
  app.get('/health', (req, res) => {
    res.status(200).json({
      status: 'UP',
      timestamp: new Date().toISOString(),
      uptime: process.uptime()
    });
  });

  // Prefixo de rotas (com proteção HMAC nas rotas de negócio)
  app.use('/v1', hmacAuth, transactionRouter);

  // Endpoint de Troubleshooting (Apenas para Desenvolvimento)
  if (process.env.NODE_ENV !== 'production') {
    app.post('/dev/troubleshooting/gen-hmac', (req, res) => {
      const HMAC_SECRET = process.env.HMAC_SECRET || 'pos_secret_key_change_in_production';
      
      const timestamp = String(Date.now());
      // O req.body já é um objeto parseado pelo express.json()
      // Se a requisição vier sem body, será {}
      const bodyStr = JSON.stringify(req.body);
      const payload = `${timestamp}.${bodyStr}`;
      
      const signature = createHmac('sha256', HMAC_SECRET).update(payload).digest('hex');

      res.json({
        headers: {
          'X-Timestamp': timestamp,
          'X-Signature': signature
        },
        debug: {
          payloadUsed: payload,
          expiresAt: new Date(Number(timestamp) + 5 * 60 * 1000).toISOString()
        }
      });
    });
  }

  // Rota Fallback (404)
  app.use((req, res) => {
    res.status(404).json({ error: 'Endpoint não encontrado.' });
  });

  return app;
}
