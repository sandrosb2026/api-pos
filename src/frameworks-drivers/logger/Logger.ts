import pino from 'pino';

// Configuração do logger estruturado para container readiness (PODs)
// Em produção, logs devem ser em formato JSON (saída padrão do pino).
// Em desenvolvimento, o pino-pretty pode formatar para melhor leitura no console.
const isDev = process.env.NODE_ENV !== 'production';

export const logger = pino({
  level: process.env.LOG_LEVEL || 'info',
  transport: isDev
    ? {
        target: 'pino-pretty',
        options: {
          colorize: true,
          translateTime: 'SYS:standard',
          ignore: 'pid,hostname'
        }
      }
    : undefined
});
