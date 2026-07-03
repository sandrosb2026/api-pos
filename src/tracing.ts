import { NodeSDK } from '@opentelemetry/sdk-node';
import { getNodeAutoInstrumentations } from '@opentelemetry/auto-instrumentations-node';
import { SimpleSpanProcessor } from '@opentelemetry/sdk-trace-node';
import { SpanExporter, ReadableSpan } from '@opentelemetry/sdk-trace-base';
import { ExportResult, ExportResultCode } from '@opentelemetry/core';

// Exporter customizado para não poluir o console com o objeto inteiro de "resource" (process, host, etc)
class CleanConsoleSpanExporter implements SpanExporter {
  export(spans: ReadableSpan[], resultCallback: (result: ExportResult) => void): void {
    for (const span of spans) {
      const durationMs = (span.duration[0] * 1000) + (span.duration[1] / 1000000);
      console.log(`[Trace] ${span.name} | TraceID: ${span.spanContext().traceId} | Duration: ${durationMs.toFixed(2)}ms`);
    }
    resultCallback({ code: ExportResultCode.SUCCESS });
  }
  shutdown(): Promise<void> {
    return Promise.resolve();
  }
}

const traceExporter = new CleanConsoleSpanExporter();
const spanProcessor = new SimpleSpanProcessor(traceExporter);

const sdk = new NodeSDK({
  spanProcessors: [spanProcessor],
  instrumentations: [
    getNodeAutoInstrumentations({
      '@opentelemetry/instrumentation-fs': {
        enabled: false // Evita excesso de traces de leitura de arquivos locais
      }
    })
  ]
});

// Inicializa o SDK do OpenTelemetry
try {
  sdk.start();
  console.log('[OTEL] OpenTelemetry inicializado e rodando com CleanConsoleSpanExporter.');
} catch (error) {
  console.error('[OTEL-ERROR] Falha ao inicializar o OpenTelemetry', error);
}

// Graceful shutdown do SDK
process.on('SIGTERM', () => {
  sdk.shutdown()
    .then(() => console.log('[OTEL] OpenTelemetry finalizado com sucesso.'))
    .catch((err) => console.error('[OTEL-ERROR] Erro ao finalizar OpenTelemetry', err))
    .finally(() => process.exit(0));
});
