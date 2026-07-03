import { Redis, RedisOptions } from 'ioredis';
import { ITransactionRepository, TransactionRecord } from '../../use-cases/ports/ITransactionRepository.js';
import { logger } from '../logger/Logger.js';

export class RedisTransactionRepository implements ITransactionRepository {
  private redis: Redis;
  private readonly ttlSeconds: number;

  constructor(redisClient?: Redis) {
    if (redisClient) {
      this.redis = redisClient;
    } else {
      const redisUrl = process.env.REDIS_URL || 'redis://localhost:6379';
      this.redis = new Redis(redisUrl, {
        lazyConnect: true,
        maxRetriesPerRequest: 3,
      });
      this.redis.on('error', (err) => {
        logger.error({ err }, 'Erro na conexão com o Redis.');
      });
    }

    const ttl = Number(process.env.IDEMPOTENCY_TTL_SECONDS);
    this.ttlSeconds = Number.isFinite(ttl) && ttl > 0 ? ttl : 0;
  }

  public async connect(): Promise<void> {
    if (this.redis.status === 'wait') {
      await this.redis.connect();
    }
  }

  public async disconnect(): Promise<void> {
    await this.redis.quit();
  }

  private getKey(terminalId: string, nsu: string): string {
    return `tx:idempotency:${terminalId}:${nsu}`;
  }

  private getInfoKey(transactionId: string): string {
    return `tx:info:${transactionId}`;
  }

  public async findByKey(terminalId: string, nsu: string): Promise<TransactionRecord | null> {
    try {
      const key = this.getKey(terminalId, nsu);
      const data = await this.redis.get(key);
      if (!data) return null;
      return JSON.parse(data) as TransactionRecord;
    } catch (err) {
      logger.error({ err, terminalId, nsu }, 'Erro ao buscar no Redis por idempotência.');
      return null;
    }
  }

  public async findByTransactionId(transactionId: string): Promise<TransactionRecord | null> {
    try {
      const key = this.getInfoKey(transactionId);
      const data = await this.redis.get(key);
      if (!data) return null;
      return JSON.parse(data) as TransactionRecord;
    } catch (err) {
      logger.error({ err, transactionId }, 'Erro ao buscar no Redis por transactionId.');
      return null;
    }
  }

  public async save(record: TransactionRecord): Promise<boolean> {
    try {
      const idempotencyKey = this.getKey(record.terminalId, record.nsu);
      const infoKey = this.getInfoKey(record.transactionId);
      const value = JSON.stringify(record);

      let result: string | null;

      if (this.ttlSeconds > 0) {
        // NX = Apenas salva se a chave não existir
        // EX = Expira em N segundos
        result = await this.redis.set(idempotencyKey, value, 'EX', this.ttlSeconds, 'NX');
      } else {
        result = await this.redis.set(idempotencyKey, value, 'NX');
      }

      // Se conseguiu inserir a chave de idempotência, também inserimos a chave secundária
      if (result === 'OK') {
        if (this.ttlSeconds > 0) {
          await this.redis.set(infoKey, value, 'EX', this.ttlSeconds);
        } else {
          await this.redis.set(infoKey, value);
        }
        return true;
      }

      return false; // A chave já existia (race condition perdida)
    } catch (err) {
      logger.error({ err, record }, 'Erro ao salvar no Redis.');
      return false; 
    }
  }

  public async updateStatus(transactionId: string, status: 'AUTHORIZED' | 'CONFIRMED' | 'VOIDED'): Promise<void> {
    try {
      const infoKey = this.getInfoKey(transactionId);
      const data = await this.redis.get(infoKey);
      if (!data) return;

      const record = JSON.parse(data) as TransactionRecord;
      record.status = status;
      const value = JSON.stringify(record);

      // Precisamos atualizar ambas as chaves
      const idempotencyKey = this.getKey(record.terminalId, record.nsu);

      if (this.ttlSeconds > 0) {
        await this.redis.pipeline()
          .set(infoKey, value, 'EX', this.ttlSeconds)
          .set(idempotencyKey, value, 'EX', this.ttlSeconds)
          .exec();
      } else {
        await this.redis.pipeline()
          .set(infoKey, value)
          .set(idempotencyKey, value)
          .exec();
      }
    } catch (err) {
      logger.error({ err, transactionId, status }, 'Erro ao atualizar status no Redis.');
    }
  }
}
