/**
 * Erro customizado lançado quando o Circuit Breaker está OPEN e rejeita
 * a chamada imediatamente (fail-fast), sem encaminhar ao gateway real.
 *
 * Permite que o controller distinga este cenário de erros de negócio
 * e retorne 503 Service Unavailable ao invés de 422.
 */
export class CircuitBreakerError extends Error {
  constructor(message = 'Serviço indisponível. O Circuit Breaker está aberto.') {
    super(message);
    this.name = 'CircuitBreakerError';
  }
}
