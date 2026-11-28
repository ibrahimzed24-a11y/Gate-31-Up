// Import pipeline (rule R17-analyse-on-import): for every imported track the order is decode, analyse (tempo, key), start the beat and drum check, and only then add it to the library.
// Nothing else may run on a track before its analysis has started. Tested in tests/importpipe.test.ts with fake steps.
export interface ImportDeps<T, B, M> {
    decode(f: File): Promise<B>;
    analyse(buf: B, name: string): Promise<M>;
    tags(f: File): Promise<Partial<M>>;
    makeItem(meta: M, f: File): T;
    startGrid(item: T, buf: B): Promise<void>;
    progress(text: string): void;
    add(items: T[]): void;
}
export async function importPipeline<T, B, M>(list: File[], d: ImportDeps<T, B, M>): Promise<{ items: T[]; failed: number; grids: Promise<void>[] }> {
    const items: T[] = [], grids: Promise<void>[] = []; let failed = 0;
    for (let i = 0; i < list.length; i++) {
        d.progress(`Analysing ${i + 1}/${list.length}: ${list[i].name}`);
        try {
            const buf = await d.decode(list[i]);
            const meta = await d.analyse(buf, list[i].name.replace(/\.[^.]+$/, ''));
            Object.assign(meta as object, await d.tags(list[i]));
            const it = d.makeItem(meta, list[i]); items.push(it); grids.push(d.startGrid(it, buf));
        } catch { failed++; }
    }
    d.add(items);
    return { items, failed, grids };
}
