import type { AnyLab, LabFile, LabId } from "@clonelab/core";

export interface ReadLab { id: LabId; lab: AnyLab; spec: unknown; label: string; files: LabFile[]; code: string; page: string }
export function hashOf(files: readonly Pick<LabFile, "path" | "content">[]): string;
export function readLabs(): Promise<{ labs: ReadLab[]; product: { page: string; code: string } }>;
