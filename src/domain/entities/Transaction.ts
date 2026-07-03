export interface TransactionProps {
  nsu: string;
  amount: number;
  terminalId: string;
  transactionId?: string;
}

export class Transaction {
  private props: TransactionProps;

  private constructor(props: TransactionProps) {
    this.props = props;
  }

  public static create(props: TransactionProps): Transaction {
    this.validate(props);
    return new Transaction(props);
  }

  private static validate(props: TransactionProps): void {
    if (!props.nsu || props.nsu.trim() === '') {
      throw new Error('O campo NSU é obrigatório.');
    }
    if (props.amount <= 0) {
      throw new Error('O valor da transação deve ser maior que zero.');
    }
    if (!props.terminalId || props.terminalId.trim() === '') {
      throw new Error('O campo Terminal ID é obrigatório.');
    }
  }

  // Getters para manter os atributos privados e imutáveis externamente
  public get nsu(): string {
    return this.props.nsu;
  }

  public get amount(): number {
    return this.props.amount;
  }

  public get terminalId(): string {
    return this.props.terminalId;
  }

  public get transactionId(): string | undefined {
    return this.props.transactionId;
  }

  // Método para associar o ID retornado pelo gateway externo
  public authorize(transactionId: string): void {
    if (!transactionId || transactionId.trim() === '') {
      throw new Error('ID de transação inválido para autorização.');
    }
    this.props.transactionId = transactionId;
  }

  // Retorna os dados como objeto simples para apresentação
  public toJSON() {
    return {
      nsu: this.nsu,
      amount: this.amount,
      terminalId: this.terminalId,
      transactionId: this.transactionId
    };
  }
}
