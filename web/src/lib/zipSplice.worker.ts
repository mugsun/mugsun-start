import { spliceZip, ZipSpliceError, type SpliceWorkerMessage, type ZipSpliceInput } from './zipSplice'

interface DedicatedWorkerScopeLike {
  onmessage: ((ev: MessageEvent<ZipSpliceInput>) => void) | null
  postMessage(message: SpliceWorkerMessage, transfer?: Transferable[]): void
}

const workerScope = self as unknown as DedicatedWorkerScopeLike

workerScope.onmessage = (ev: MessageEvent<ZipSpliceInput>) => {
  try {
    const zipBytes = spliceZip(ev.data)
    const buffer =
      zipBytes.buffer instanceof ArrayBuffer &&
      zipBytes.byteOffset === 0 &&
      zipBytes.byteLength === zipBytes.buffer.byteLength
        ? zipBytes.buffer
        : zipBytes.slice().buffer
    workerScope.postMessage({ ok: true, buffer }, [buffer])
  } catch (e) {
    const code = e instanceof ZipSpliceError ? e.code : 'WORKER_ERROR'
    const message = e instanceof Error ? e.message : String(e)
    workerScope.postMessage({ ok: false, code, message })
  }
}
