import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { CircuitBreaker, CircuitState } from './CircuitBreaker.js';
import { CircuitBreakerError } from './CircuitBreakerError.js';
import { BulkheadError } from './BulkheadError.js';

describe('CircuitBreaker', () => {
  let cb: CircuitBreaker;

  beforeEach(() => {
    cb = new CircuitBreaker({
      name: 'TestCB',
      failureThreshold: 3,
      resetTimeoutMs: 100, // Tempo curto para os testes não demorarem
      maxConcurrentRequests: 2
    });
  });

  it('deve executar com sucesso no estado CLOSED', async () => {
    const result = await cb.execute(async () => 'sucesso');
    expect(result).toBe('sucesso');
    expect(cb.getState()).toBe(CircuitState.CLOSED);
  });

  it('deve abrir (OPEN) após atingir o limite de falhas', async () => {
    const failFn = async () => { throw new Error('Falha simulada'); };

    // 1 falha
    await expect(cb.execute(failFn)).rejects.toThrow('Falha simulada');
    expect(cb.getState()).toBe(CircuitState.CLOSED);

    // 2 falhas
    await expect(cb.execute(failFn)).rejects.toThrow('Falha simulada');
    expect(cb.getState()).toBe(CircuitState.CLOSED);

    // 3 falhas -> deve abrir o circuito
    await expect(cb.execute(failFn)).rejects.toThrow('Falha simulada');
    expect(cb.getState()).toBe(CircuitState.OPEN);

    // 4ª tentativa -> deve ser rejeitada imediatamente pelo CB
    await expect(cb.execute(failFn)).rejects.toThrow(CircuitBreakerError);
  });

  it('deve passar para HALF_OPEN e recuperar (CLOSED) após sucesso', async () => {
    const failFn = async () => { throw new Error('Falha simulada'); };
    
    // Forçar OPEN
    for (let i = 0; i < 3; i++) {
      await expect(cb.execute(failFn)).rejects.toThrow();
    }
    expect(cb.getState()).toBe(CircuitState.OPEN);

    // Esperar o resetTimeoutMs passar para transitar para HALF_OPEN na próxima requisição
    await new Promise(r => setTimeout(r, 150));

    // O CB agora permite UMA requisição passar (estado HALF_OPEN implícito no momento de tentar).
    // Se a requisição for bem sucedida, ele fecha (CLOSED).
    const result = await cb.execute(async () => 'recuperado');
    expect(result).toBe('recuperado');
    expect(cb.getState()).toBe(CircuitState.CLOSED);
  });

  it('deve lançar BulkheadError se estourar concorrência máxima', async () => {
    // maxConcurrentRequests é 2
    const resolvers: Function[] = [];
    const holdFn = () => new Promise(r => { resolvers.push(r); });

    // Enviar 2 simultâneas
    const p1 = cb.execute(holdFn);
    const p2 = cb.execute(holdFn);

    // A 3ª deve dar erro de Bulkhead imediatamente
    await expect(cb.execute(async () => 'vai dar erro')).rejects.toThrow(BulkheadError);

    // Liberar as duas presas para não deixar processo pendurado
    resolvers.forEach(r => r());
    await Promise.all([p1, p2]);
  });
});
