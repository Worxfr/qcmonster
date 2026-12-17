// Invocation asynchrone de `validated-gen` (V1). Charge a la demande: le SDK n'est lu qu'au premier appel.
import type { ValidatedInvoker } from './service.js';

export function validatedInvoker(fnName: string = process.env.VALIDATED_GEN_FUNCTION ?? ''): ValidatedInvoker {
  return {
    async invoke(input) {
      if (!fnName) throw new Error('VALIDATED_GEN_FUNCTION manquant');
      const { LambdaClient, InvokeCommand } = await import('@aws-sdk/client-lambda');
      await new LambdaClient({}).send(new InvokeCommand({ FunctionName: fnName, InvocationType: 'Event', Payload: Buffer.from(JSON.stringify(input)) }));
    },
  };
}
