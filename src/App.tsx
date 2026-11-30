/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import {
  AlertCircle,
  AlertTriangle,
  Camera,
  Check,
  CheckCircle2,
  ChevronDown,
  Download,
  FileCode,
  FileText,
  ImagePlus,
  Images,
  Loader2,
  Plus,
  Printer,
  RefreshCw,
  ScanSearch,
  Sparkles,
  Trash2,
  UploadCloud,
  X,
  XCircle,
} from 'lucide-react';
import {type ChangeEvent, type DragEvent, useEffect, useRef, useState} from 'react';

const REQUEST_TIMEOUT_MS = 35_000;
const STORAGE_KEY = 'vt_inspection_history';
const TEMPLATES_STORAGE_KEY = 'custom_ncr_templates';
const PROJECT_SPECS_STORAGE_KEY = 'project_specifications';

const SPEC_CODE_OPTIONS = [
  'ASME B31.3 (Normal Fluid Service)',
  'ASME B31.3 (Category M / Severe Cyclic - 엄격 기준)',
  'API 1104 (Pipeline Welding)',
  'ASME BPE / SEMI (반도체·클린룸 오비탈/TIG)',
] as const;

type SpecCode = (typeof SPEC_CODE_OPTIONS)[number];

interface FieldMetadata {
  specCode: SpecCode;
  lineNo: string;
  jointNo: string;
  materialProcess: string;
  inspector: string;
  projectSpecDocNo?: string;
  projectSpecRequirements?: string;
}

export interface ProjectSpecItem {
  id: string;
  docNo: string;
  name: string;
  requirements: string;
  createdAt: string;
}

const DEFAULT_SAMPLE_SPECS: ProjectSpecItem[] = [
  {
    id: 'sample-spec-p4',
    docNo: 'PRJ-SP-P-001',
    name: '플랜트 고순도 배관 용접 시방서 (AWS D18.2 / ASME 기준)',
    requirements: `- 언더컷(Undercut): 깊이 0.4mm 이하만 허용하며, 모재 두께 10% 초과 시 즉시 불합격(REJECT)
- 산화변색(Heat Tint): AWS D18.2 Level 3 이하만 허용 (진한 청색, 보라색, 흑색 산화 피막은 불합격 REJECT)
- 스패터 및 아크 스트라이크: 배관 내외면 스패터 일체 잔류 금지 (전면 제거 필수)
- 용접 비드(Crown): 비드 폭 편차 ±1.5mm 이내 균일할 것, 단차 및 노치 형상 불허
- 표면 결함: 균열(Crack), 표면 기공(Porosity), 용융 불량 일절 불허`,
    createdAt: '2026-11-30',
  },
];

function loadProjectSpecs(): ProjectSpecItem[] {
  try {
    const raw = localStorage.getItem(PROJECT_SPECS_STORAGE_KEY);
    if (!raw) return DEFAULT_SAMPLE_SPECS;
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed) && parsed.length > 0) {
      return parsed;
    }
    return DEFAULT_SAMPLE_SPECS;
  } catch {
    return DEFAULT_SAMPLE_SPECS;
  }
}

function saveProjectSpecs(specs: ProjectSpecItem[]) {
  try {
    localStorage.setItem(PROJECT_SPECS_STORAGE_KEY, JSON.stringify(specs));
  } catch (err) {
    console.error('Failed to save project specs to localStorage', err);
  }
}

interface WeldInspectionResult {
  judgment: 'ACCEPT' | 'REJECT';
  defect_name_en: string;
  defect_name_ko: string;
  code_reference: string;
  observation: string;
  corrective_action: string;
  root_cause: string;
  ncr_summary: string;
}

interface InspectWeldApiResponse {
  result?: WeldInspectionResult;
  metadata?: FieldMetadata;
  rawText?: string;
  parseError?: string;
  text?: string;
  error?: string;
}

interface ParseFallbackState {
  parseError: string;
  rawText: string;
}

export interface InspectionHistoryItem {
  id: string;
  timestamp: string;
  lineNo: string;
  jointNo: string;
  materialProcess: string;
  specCode: string;
  judgment: 'ACCEPT' | 'REJECT';
  defectName: string;
  correctiveAction: string;
  inspector?: string;
  projectSpecDocNo?: string;
}

export interface CustomNcrTemplate {
  id: string;
  name: string;
  htmlContent: string;
  createdAt: string;
}

export interface NcrPhotoItem {
  id: string;
  slot: number;
  url: string;
  caption: string;
}

interface TemplateFileItem {
  id: string;
  file: File;
  previewUrl: string;
  isPdf: boolean;
  name: string;
  size: number;
}

function loadInspectionHistory(): InspectionHistoryItem[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      return parsed;
    }
    return [];
  } catch {
    return [];
  }
}

function saveInspectionHistory(items: InspectionHistoryItem[]) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(items));
  } catch (err) {
    console.error('Failed to save inspection history to localStorage', err);
  }
}

function loadCustomTemplates(): CustomNcrTemplate[] {
  try {
    const raw = localStorage.getItem(TEMPLATES_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      return parsed;
    }
    return [];
  } catch {
    return [];
  }
}

function saveCustomTemplates(templates: CustomNcrTemplate[]) {
  try {
    localStorage.setItem(TEMPLATES_STORAGE_KEY, JSON.stringify(templates));
  } catch (err) {
    console.error('Failed to save custom templates to localStorage', err);
  }
}

function formatFileSize(bytes: number): string {
  if (bytes < 1024) {
    return `${bytes} B`;
  }
  if (bytes < 1024 * 1024) {
    return `${(bytes / 1024).toFixed(1)} KB`;
  }
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function getTodayDateString(): string {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function getDefaultNcrNo(): string {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `NCR-${year}${month}${day}-001`;
}

function readFileAsBase64(file: File): Promise<{base64: string; mimeType: string; name: string}> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result !== 'string') {
        reject(new Error('파일을 읽는 데 실패했습니다.'));
        return;
      }
      const commaIndex = reader.result.indexOf(',');
      if (commaIndex === -1) {
        reject(new Error('올바른 파일 데이터 형식이 아닙니다.'));
        return;
      }
      const base64 = reader.result.slice(commaIndex + 1);
      let mimeType = file.type;
      if (!mimeType) {
        const lower = file.name.toLowerCase();
        if (lower.endsWith('.pdf')) {
          mimeType = 'application/pdf';
        } else if (lower.endsWith('.txt')) {
          mimeType = 'text/plain';
        } else {
          mimeType = 'image/jpeg';
        }
      }
      resolve({base64, mimeType, name: file.name});
    };
    reader.onerror = () => {
      reject(new Error('파일을 읽는 중 오류가 발생했습니다.'));
    };
    reader.readAsDataURL(file);
  });
}

function isValidInspectionResult(value: unknown): value is WeldInspectionResult {
  if (!value || typeof value !== 'object') {
    return false;
  }
  const obj = value as Record<string, unknown>;
  return (
    (obj.judgment === 'ACCEPT' || obj.judgment === 'REJECT') &&
    typeof obj.defect_name_en === 'string' &&
    typeof obj.defect_name_ko === 'string' &&
    typeof obj.code_reference === 'string' &&
    typeof obj.observation === 'string' &&
    typeof obj.corrective_action === 'string' &&
    typeof obj.root_cause === 'string' &&
    typeof obj.ncr_summary === 'string'
  );
}

function tryParseStructuredJson(raw: string): {
  result?: WeldInspectionResult;
  parseError?: string;
} {
  const cleaned = raw
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/, '')
    .trim();

  try {
    const parsed: unknown = JSON.parse(cleaned);
    if (isValidInspectionResult(parsed)) {
      return {result: parsed};
    }
    return {
      parseError: '응답 JSON에 필수 VT 판독 필드(8개)가 누락되었거나 형식이 올바르지 않습니다.',
    };
  } catch (err) {
    const reason = err instanceof Error ? err.message : String(err);
    return {parseError: `JSON 파싱 오류: ${reason}`};
  }
}

function normalizeDisplayValue(value: string): string {
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : '미기재';
}

function renderTemplateHtml(
  templateHtml: string,
  data: {
    ncrNo: string;
    date: string;
    projectName: string;
    lineNo: string;
    jointNo: string;
    materialWeld: string;
    specCode: string;
    inspector: string;
    defectName: string;
    observation: string;
    rootCause: string;
    correctiveAction: string;
  },
  photos: NcrPhotoItem[],
): string {
  let html = templateHtml
    .replace(/{{NCR_NO}}/g, data.ncrNo)
    .replace(/{{DATE}}/g, data.date)
    .replace(/{{PROJECT_NAME}}/g, data.projectName)
    .replace(/{{LINE_NO}}/g, data.lineNo)
    .replace(/{{JOINT_NO}}/g, data.jointNo)
    .replace(/{{MATERIAL_WELD}}/g, data.materialWeld)
    .replace(/{{SPEC_CODE}}/g, data.specCode)
    .replace(/{{INSPECTOR}}/g, data.inspector)
    .replace(/{{DEFECT_NAME}}/g, data.defectName)
    .replace(/{{OBSERVATION}}/g, data.observation)
    .replace(/{{ROOT_CAUSE}}/g, data.rootCause)
    .replace(/{{CORRECTIVE_ACTION}}/g, data.correctiveAction);

  let highestMappedSlot = 0;

  for (let s = 1; s <= 6; s++) {
    const photo = photos.find((p) => p.slot === s);
    const photoSlotRegex = new RegExp(`{{PHOTO_${s}}}`, 'g');

    if (photoSlotRegex.test(html)) {
      highestMappedSlot = Math.max(highestMappedSlot, s);
      const replacement =
        photo && photo.url
          ? `<div class="ncr-photo-wrapper relative group" style="display:inline-block;max-width:100%;text-align:center;">
               <img src="${photo.url}" alt="Photo ${s}" style="max-height:180px;max-width:100%;object-fit:contain;border:1px solid #cbd5e1;border-radius:2px;cursor:pointer;" data-action="change-slot" data-slot="${s}" title="클릭하여 사진 변경" />
               <div class="no-print" style="margin-top:4px;display:flex;justify-content:center;gap:6px;">
                 <button type="button" data-action="change-slot" data-slot="${s}" style="font-size:11px;background:#1e293b;color:#fff;border:none;padding:2px 8px;border-radius:3px;cursor:pointer;">[사진 변경]</button>
                 <button type="button" data-action="delete-slot" data-slot="${s}" style="font-size:11px;background:#e11d48;color:#fff;border:none;padding:2px 8px;border-radius:3px;cursor:pointer;">[사진 삭제]</button>
               </div>
               <p style="font-size:11px;color:#64748b;margin-top:3px;font-family:monospace;">${photo.caption || `Photo ${s}. 현장 사진`}</p>
             </div>`
          : `<div class="no-print empty-slot" data-action="change-slot" data-slot="${s}" style="cursor:pointer;border:2px dashed #94a3b8;padding:20px;text-align:center;color:#64748b;background:#f8fafc;border-radius:4px;min-height:130px;display:flex;flex-direction:column;align-items:center;justify-content:center;">
               <span style="font-weight:600;font-size:12px;">+ [Photo ${s} 클릭하여 사진 등록]</span>
             </div>`;
      html = html.replace(photoSlotRegex, replacement);
    }
  }

  // Handle legacy {{PHOTO_URL}} as alias for slot 1
  if (html.includes('{{PHOTO_URL}}')) {
    highestMappedSlot = Math.max(highestMappedSlot, 1);
    const photo1 = photos.find((p) => p.slot === 1);
    const photo1Url = photo1?.url || '';
    const replacement = photo1Url
      ? `<img src="${photo1Url}" alt="Photo 1" style="max-height:180px;max-width:100%;object-fit:contain;border:1px solid #cbd5e1;cursor:pointer;" data-action="change-slot" data-slot="1" />`
      : `<span style="font-size:11px;color:#94a3b8;">[사진 없음]</span>`;
    html = html.replace(/{{PHOTO_URL}}/g, replacement);
  }

  // If there are additional photos unmapped in template slots, append an extra photo attachment page
  const unmappedPhotos = photos.filter((p) => p.slot > highestMappedSlot && p.url);
  if (unmappedPhotos.length > 0) {
    const extraPagesHtml = `
      <div class="ncr-a4-page" style="page-break-after: avoid; break-after: avoid; box-sizing: border-box; width: 100%; max-width: 210mm; min-height: 297mm; background: #ffffff; color: #0f172a; font-family: sans-serif; padding: 20px; border: 2px solid #0f172a; margin: 24px auto 0 auto;">
        <div style="border-bottom: 2px solid #0f172a; padding-bottom: 8px; margin-bottom: 16px; display: flex; justify-content: space-between; align-items: center;">
          <h3 style="font-size: 15px; font-weight: bold; margin: 0;">현장 추가 증빙 사진대지 (Photo Attachment Sheet)</h3>
          <span style="font-size: 12px; font-family: monospace; color: #64748b;">NCR No. ${data.ncrNo}</span>
        </div>
        <div style="display: grid; grid-template-columns: repeat(2, 1fr); gap: 16px;">
          ${unmappedPhotos
            .map(
              (p) => `
            <div style="border: 1px solid #cbd5e1; padding: 8px; text-align: center; background: #fafafa; border-radius: 2px;">
              <img src="${p.url}" alt="Photo ${p.slot}" style="max-height: 180px; max-width: 100%; object-fit: contain; cursor: pointer;" data-action="change-slot" data-slot="${p.slot}" />
              <div class="no-print" style="margin-top: 6px; display: flex; justify-content: center; gap: 6px;">
                <button type="button" data-action="change-slot" data-slot="${p.slot}" style="font-size:11px;background:#1e293b;color:#fff;border:none;padding:2px 8px;border-radius:3px;cursor:pointer;">[사진 변경]</button>
                <button type="button" data-action="delete-slot" data-slot="${p.slot}" style="font-size:11px;background:#e11d48;color:#fff;border:none;padding:2px 8px;border-radius:3px;cursor:pointer;">[사진 삭제]</button>
              </div>
              <p style="font-size: 11px; color: #475569; margin-top: 4px; font-family: monospace;">${p.caption}</p>
            </div>
          `,
            )
            .join('')}
        </div>
      </div>
    `;
    html += extraPagesHtml;
  }

  return html;
}

export default function App() {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const templateFileInputRef = useRef<HTMLInputElement | null>(null);
  const slotPhotoFileInputRef = useRef<HTMLInputElement | null>(null);
  const activeSlotNumRef = useRef<number>(1);

  const [specCode, setSpecCode] = useState<SpecCode>(SPEC_CODE_OPTIONS[0]);
  const [lineNo, setLineNo] = useState<string>('');
  const [jointNo, setJointNo] = useState<string>('');
  const [materialProcess, setMaterialProcess] = useState<string>('');
  const [inspector, setInspector] = useState<string>('');

  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [inspectionResult, setInspectionResult] = useState<WeldInspectionResult | null>(null);
  const [inspectedMetadata, setInspectedMetadata] = useState<FieldMetadata | null>(null);
  const [parseFallback, setParseFallback] = useState<ParseFallbackState | null>(null);
  const [errorMessage, setErrorMessage] = useState<string>('');

  // NCR 양식 모달 및 편집 가능한 필드 상태
  const [isNcrModalOpen, setIsNcrModalOpen] = useState<boolean>(false);
  const [projectName, setProjectName] = useState<string>('배관 플랜트 신설 및 개선 공사');
  const [ncrNo, setNcrNo] = useState<string>(getDefaultNcrNo);
  const [issueDate, setIssueDate] = useState<string>(getTodayDateString);

  // 일일 육안검사(VT) 누적 이력 상태
  const [history, setHistory] = useState<InspectionHistoryItem[]>([]);

  // Stage 6: 다중 사진 슬롯 관리 상태
  const [ncrPhotos, setNcrPhotos] = useState<NcrPhotoItem[]>([]);

  // Stage 5 & 6: 회사 표준 다중 페이지 NCR 템플릿 복제 및 관리 상태
  const [templates, setTemplates] = useState<CustomNcrTemplate[]>([]);
  const [selectedTemplateId, setSelectedTemplateId] = useState<string>('default');
  const [isClonerModalOpen, setIsClonerModalOpen] = useState<boolean>(false);
  const [templateFiles, setTemplateFiles] = useState<TemplateFileItem[]>([]);
  const [newTemplateName, setNewTemplateName] = useState<string>('');
  const [isCloning, setIsCloning] = useState<boolean>(false);
  const [cloneError, setCloneError] = useState<string>('');
  const [clonedHtmlResult, setClonedHtmlResult] = useState<string>('');

  // Stage 7: 프로젝트 시방서(Project Spec) 최우선 적용 관리 상태
  const [projectSpecs, setProjectSpecs] = useState<ProjectSpecItem[]>([]);
  const [selectedProjectSpecId, setSelectedProjectSpecId] = useState<string>('sample-spec-p4');
  const [isSpecModalOpen, setIsSpecModalOpen] = useState<boolean>(false);
  const [specFiles, setSpecFiles] = useState<TemplateFileItem[]>([]);
  const [specTextInput, setSpecTextInput] = useState<string>('');
  const [specDocNoInput, setSpecDocNoInput] = useState<string>('');
  const [specNameInput, setSpecNameInput] = useState<string>('');
  const [specRequirementsInput, setSpecRequirementsInput] = useState<string>('');
  const [isAnalyzingSpec, setIsAnalyzingSpec] = useState<boolean>(false);
  const [specAnalysisError, setSpecAnalysisError] = useState<string>('');
  const [isEditingExistingSpec, setIsEditingExistingSpec] = useState<string | null>(null);

  const specFileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    setHistory(loadInspectionHistory());
    setTemplates(loadCustomTemplates());
    setProjectSpecs(loadProjectSpecs());
  }, []);

  useEffect(() => {
    return () => {
      if (previewUrl) {
        URL.revokeObjectURL(previewUrl);
      }
      templateFiles.forEach((item) => {
        if (item.previewUrl) URL.revokeObjectURL(item.previewUrl);
      });
      specFiles.forEach((item) => {
        if (item.previewUrl) URL.revokeObjectURL(item.previewUrl);
      });
    };
  }, [previewUrl, templateFiles, specFiles]);

  // ESC 키 누를 시 모달 닫기
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (isSpecModalOpen) {
          setIsSpecModalOpen(false);
        } else if (isClonerModalOpen) {
          setIsClonerModalOpen(false);
        } else if (isNcrModalOpen) {
          setIsNcrModalOpen(false);
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isNcrModalOpen, isClonerModalOpen, isSpecModalOpen]);

  const recordHistoryItem = (
    result: WeldInspectionResult,
    meta: FieldMetadata,
  ) => {
    const newItem: InspectionHistoryItem = {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      timestamp: new Date().toLocaleString('ko-KR', {
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
        hour12: false,
      }),
      lineNo: meta.lineNo,
      jointNo: meta.jointNo,
      materialProcess: meta.materialProcess,
      specCode: meta.specCode,
      judgment: result.judgment,
      defectName: `${result.defect_name_ko} (${result.defect_name_en})`,
      correctiveAction: result.corrective_action,
      inspector: meta.inspector,
      projectSpecDocNo: meta.projectSpecDocNo,
    };

    setHistory((prev) => {
      const updated = [newItem, ...prev];
      saveInspectionHistory(updated);
      return updated;
    });
  };

  const handleDeleteHistoryItem = (id: string) => {
    setHistory((prev) => {
      const updated = prev.filter((item) => item.id !== id);
      saveInspectionHistory(updated);
      return updated;
    });
  };

  const handleClearAllHistory = () => {
    if (window.confirm('금일 누적된 검사 이력을 모두 삭제하시겠습니까?')) {
      setHistory([]);
      saveInspectionHistory([]);
    }
  };

  const handleExportCsv = () => {
    if (history.length === 0) return;

    // 한글 깨짐 방지 UTF-8 BOM
    const BOM = '\uFEFF';
    const headers = [
      '일시',
      'Line No.',
      'Joint No.',
      '재질/용접법',
      '적용 규격',
      '판정',
      '결함명',
      '시정 조치',
      '검사원',
    ];

    const escapeCsv = (val: string | undefined): string => {
      const str = (val ?? '').toString();
      if (str.includes(',') || str.includes('"') || str.includes('\n') || str.includes('\r')) {
        return `"${str.replace(/"/g, '""')}"`;
      }
      return str;
    };

    const rows = history.map((item) => [
      escapeCsv(item.timestamp),
      escapeCsv(item.lineNo),
      escapeCsv(item.jointNo),
      escapeCsv(item.materialProcess),
      escapeCsv(
        item.projectSpecDocNo
          ? `[시방서: ${item.projectSpecDocNo} (우선 적용)] ${item.specCode}`
          : item.specCode,
      ),
      escapeCsv(item.judgment),
      escapeCsv(item.defectName),
      escapeCsv(item.correctiveAction),
      escapeCsv(item.inspector || '미기재'),
    ]);

    const csvContent =
      BOM +
      [headers.join(','), ...rows.map((r) => r.join(','))].join('\r\n');

    const blob = new Blob([csvContent], {type: 'text/csv;charset=utf-8;'});
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    const today = getTodayDateString().replace(/-/g, '');
    link.href = url;
    link.setAttribute('download', `VT_Inspection_History_${today}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const applySelectedFile = (file: File | null) => {
    if (!file) {
      return;
    }
    if (!file.type.startsWith('image/')) {
      setErrorMessage('이미지 파일만 첨부할 수 있습니다.');
      return;
    }

    if (previewUrl) {
      URL.revokeObjectURL(previewUrl);
    }

    const nextPreviewUrl = URL.createObjectURL(file);
    setSelectedFile(file);
    setPreviewUrl(nextPreviewUrl);
    setInspectionResult(null);
    setInspectedMetadata(null);
    setParseFallback(null);
    setErrorMessage('');
    setIsNcrModalOpen(false);

    // 슬롯 1에 기본 사진 등록
    setNcrPhotos([
      {
        id: 'photo-1',
        slot: 1,
        url: nextPreviewUrl,
        caption: 'Photo 1. 용접 결함 검측 사진 (AI 판독)',
      },
    ]);
  };

  const handleFileChange = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0] ?? null;
    applySelectedFile(file);
    event.target.value = '';
  };

  const handleDragOver = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setIsDragging(true);
  };

  const handleDragLeave = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setIsDragging(false);
  };

  const handleDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setIsDragging(false);
    const file = event.dataTransfer.files?.[0] ?? null;
    applySelectedFile(file);
  };

  const handleOpenFilePicker = () => {
    fileInputRef.current?.click();
  };

  // 다중 양식 파일 선택 처리 (이미지 여러 장 또는 PDF)
  const handleTemplateFilesChange = (event: ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(event.target.files ?? []);
    if (files.length === 0) return;

    const newItems: TemplateFileItem[] = files.map((f) => {
      const isPdf = f.type === 'application/pdf' || f.name.toLowerCase().endsWith('.pdf');
      const url = isPdf ? '' : URL.createObjectURL(f);
      return {
        id: `tf-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        file: f,
        previewUrl: url,
        isPdf,
        name: f.name,
        size: f.size,
      };
    });

    setTemplateFiles((prev) => [...prev, ...newItems]);
    setCloneError('');
    setClonedHtmlResult('');

    if (!newTemplateName && files[0]) {
      const baseName = files[0].name.replace(/\.[^/.]+$/, '').trim();
      setNewTemplateName(baseName ? `${baseName} 표준 양식` : '신규 회사 표준 양식');
    }

    event.target.value = '';
  };

  const handleRemoveTemplateFile = (id: string) => {
    setTemplateFiles((prev) => {
      const target = prev.find((item) => item.id === id);
      if (target?.previewUrl) {
        URL.revokeObjectURL(target.previewUrl);
      }
      return prev.filter((item) => item.id !== id);
    });
  };

  // AI 다중 페이지 회사 양식 구조 복제 실행
  const handleCloneTemplate = async () => {
    if (templateFiles.length === 0 || isCloning) return;

    setIsCloning(true);
    setCloneError('');
    setClonedHtmlResult('');

    try {
      const filePayloads = await Promise.all(
        templateFiles.map((tf) => readFileAsBase64(tf.file)),
      );

      const res = await fetch('/api/clone-ncr-template', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({files: filePayloads}),
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || '양식 분석에 실패했습니다.');
      }

      if (!data.templateHtml) {
        throw new Error('변환된 템플릿 HTML 데이터를 받지 못했습니다.');
      }

      setClonedHtmlResult(data.templateHtml);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setCloneError(msg);
    } finally {
      setIsCloning(false);
    }
  };

  // 복제된 양식 최종 저장 및 적용
  const handleSaveClonedTemplate = () => {
    if (!clonedHtmlResult) return;
    const templateName = newTemplateName.trim() || '신규 회사 표준 양식';
    const newTemplate: CustomNcrTemplate = {
      id: `tmpl-${Date.now()}`,
      name: templateName,
      htmlContent: clonedHtmlResult,
      createdAt: getTodayDateString(),
    };

    const updated = [...templates, newTemplate];
    setTemplates(updated);
    saveCustomTemplates(updated);
    setSelectedTemplateId(newTemplate.id);
    setIsClonerModalOpen(false);
    templateFiles.forEach((tf) => {
      if (tf.previewUrl) URL.revokeObjectURL(tf.previewUrl);
    });
    setTemplateFiles([]);
    setClonedHtmlResult('');
  };

  const handleDeleteTemplate = (templateId: string) => {
    if (window.confirm('선택한 회사 양식을 템플릿 목록에서 삭제하시겠습니까?')) {
      const updated = templates.filter((t) => t.id !== templateId);
      setTemplates(updated);
      saveCustomTemplates(updated);
      if (selectedTemplateId === templateId) {
        setSelectedTemplateId('default');
      }
    }
  };

  // Stage 7: 프로젝트 시방서 관리 메서드
  const handleOpenSpecModal = (specToEdit?: ProjectSpecItem) => {
    setSpecAnalysisError('');
    if (specToEdit) {
      setIsEditingExistingSpec(specToEdit.id);
      setSpecDocNoInput(specToEdit.docNo);
      setSpecNameInput(specToEdit.name);
      setSpecRequirementsInput(specToEdit.requirements);
      setSpecTextInput('');
    } else {
      setIsEditingExistingSpec(null);
      setSpecDocNoInput('');
      setSpecNameInput('');
      setSpecRequirementsInput('');
      setSpecTextInput('');
    }
    specFiles.forEach((f) => {
      if (f.previewUrl) URL.revokeObjectURL(f.previewUrl);
    });
    setSpecFiles([]);
    setIsSpecModalOpen(true);
  };

  const handleSpecFilesChange = (event: ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(event.target.files ?? []);
    if (files.length === 0) return;

    const newItems: TemplateFileItem[] = files.map((f) => {
      const isPdf = f.type === 'application/pdf' || f.name.toLowerCase().endsWith('.pdf');
      const isTxt = f.type === 'text/plain' || f.name.toLowerCase().endsWith('.txt');
      const url = isPdf || isTxt ? '' : URL.createObjectURL(f);
      return {
        id: `sf-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        file: f,
        previewUrl: url,
        isPdf,
        name: f.name,
        size: f.size,
      };
    });

    setSpecFiles((prev) => [...prev, ...newItems]);
    setSpecAnalysisError('');
    event.target.value = '';
  };

  const handleRemoveSpecFile = (id: string) => {
    setSpecFiles((prev) => {
      const target = prev.find((item) => item.id === id);
      if (target?.previewUrl) {
        URL.revokeObjectURL(target.previewUrl);
      }
      return prev.filter((item) => item.id !== id);
    });
  };

  const handleAnalyzeProjectSpec = async () => {
    if ((specFiles.length === 0 && !specTextInput.trim()) || isAnalyzingSpec) return;

    setIsAnalyzingSpec(true);
    setSpecAnalysisError('');

    try {
      const filePayloads = await Promise.all(
        specFiles.map((sf) => readFileAsBase64(sf.file)),
      );

      const res = await fetch('/api/extract-project-spec', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({
          files: filePayloads,
          text: specTextInput.trim(),
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || '시방서 분석에 실패했습니다.');
      }

      if (data.docNo) setSpecDocNoInput(data.docNo);
      if (data.title) setSpecNameInput(data.title);
      if (data.requirements) setSpecRequirementsInput(data.requirements);
    } catch (err) {
      setSpecAnalysisError(err instanceof Error ? err.message : String(err));
    } finally {
      setIsAnalyzingSpec(false);
    }
  };

  const handleSaveProjectSpec = () => {
    const docNo = specDocNoInput.trim() || 'PRJ-SPEC-001';
    const name = specNameInput.trim() || `${docNo} 프로젝트 시방서`;
    const requirements = specRequirementsInput.trim();

    if (!requirements) {
      setSpecAnalysisError('VT 육안검사 핵심 기준 조항을 입력하거나 AI 분석을 실행해 주세요.');
      return;
    }

    if (isEditingExistingSpec) {
      const updated = projectSpecs.map((s) =>
        s.id === isEditingExistingSpec
          ? {...s, docNo, name, requirements}
          : s,
      );
      setProjectSpecs(updated);
      saveProjectSpecs(updated);
      setSelectedProjectSpecId(isEditingExistingSpec);
    } else {
      const newSpec: ProjectSpecItem = {
        id: `spec-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        docNo,
        name,
        requirements,
        createdAt: getTodayDateString(),
      };
      const updated = [newSpec, ...projectSpecs];
      setProjectSpecs(updated);
      saveProjectSpecs(updated);
      setSelectedProjectSpecId(newSpec.id);
    }

    setIsSpecModalOpen(false);
  };

  const handleDeleteProjectSpec = (specId: string) => {
    if (window.confirm('선택한 프로젝트 시방서를 목록에서 삭제하시겠습니까?')) {
      const updated = projectSpecs.filter((s) => s.id !== specId);
      setProjectSpecs(updated);
      saveProjectSpecs(updated);
      if (selectedProjectSpecId === specId) {
        setSelectedProjectSpecId(updated.length > 0 ? updated[0].id : 'none');
      }
    }
  };

  // Stage 6: 특정 사진 슬롯 등록/변경 처리
  const handleSlotFileChange = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0] ?? null;
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      alert('이미지 파일만 선택할 수 있습니다.');
      return;
    }

    const nextUrl = URL.createObjectURL(file);
    const targetSlot = activeSlotNumRef.current;

    setNcrPhotos((prev) => {
      const existingIndex = prev.findIndex((p) => p.slot === targetSlot);
      if (existingIndex >= 0) {
        const copy = [...prev];
        copy[existingIndex] = {
          ...copy[existingIndex],
          url: nextUrl,
        };
        return copy;
      }
      return [
        ...prev,
        {
          id: `photo-${Date.now()}`,
          slot: targetSlot,
          url: nextUrl,
          caption: `Photo ${targetSlot}. 현장 추가 사진 (${file.name.replace(/\.[^/.]+$/, '')})`,
        },
      ];
    });

    event.target.value = '';
  };

  // 특정 슬롯 사진 삭제
  const handleDeletePhotoSlot = (slotNum: number) => {
    if (slotNum === 1) {
      setNcrPhotos((prev) =>
        prev.map((p) => (p.slot === 1 ? {...p, url: ''} : p)),
      );
    } else {
      setNcrPhotos((prev) => {
        const filtered = prev.filter((p) => p.slot !== slotNum);
        // re-index remaining slots > 1
        return filtered.map((p, idx) => ({...p, slot: idx + 1}));
      });
    }
  };

  // 신규 사진 추가 트리거
  const handleAddPhotoSlot = () => {
    const nextSlot = ncrPhotos.length + 1;
    activeSlotNumRef.current = nextSlot;
    slotPhotoFileInputRef.current?.click();
  };

  // 커스텀 템플릿 영역 클릭 이벤트 위임 (data-action 감지)
  const handleCustomContainerClick = (e: React.MouseEvent<HTMLDivElement>) => {
    const target = (e.target as HTMLElement).closest('[data-action]') as HTMLElement | null;
    if (!target) return;
    const action = target.getAttribute('data-action');
    const slotStr = target.getAttribute('data-slot');
    const slot = slotStr ? parseInt(slotStr, 10) : 1;

    if (action === 'change-slot') {
      e.preventDefault();
      e.stopPropagation();
      activeSlotNumRef.current = slot;
      slotPhotoFileInputRef.current?.click();
    } else if (action === 'delete-slot') {
      e.preventDefault();
      e.stopPropagation();
      handleDeletePhotoSlot(slot);
    }
  };

  const handleInspect = async () => {
    if (!selectedFile || isLoading) {
      return;
    }

    setIsLoading(true);
    setErrorMessage('');
    setInspectionResult(null);
    setInspectedMetadata(null);
    setParseFallback(null);
    setIsNcrModalOpen(false);

    const activeSpec = projectSpecs.find((s) => s.id === selectedProjectSpecId) ?? null;

    const submittedMetadata: FieldMetadata = {
      specCode,
      lineNo: normalizeDisplayValue(lineNo),
      jointNo: normalizeDisplayValue(jointNo),
      materialProcess: normalizeDisplayValue(materialProcess),
      inspector: normalizeDisplayValue(inspector),
      projectSpecDocNo: activeSpec ? activeSpec.docNo : undefined,
      projectSpecRequirements: activeSpec ? activeSpec.requirements : undefined,
    };

    const controller = new AbortController();
    let timeoutId: ReturnType<typeof setTimeout> | undefined;

    try {
      const {base64, mimeType} = await readFileAsBase64(selectedFile);

      timeoutId = setTimeout(() => {
        controller.abort();
      }, REQUEST_TIMEOUT_MS);

      const response = await fetch('/api/inspect-weld', {
        method: 'POST',
        credentials: 'same-origin',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify({
          base64,
          mimeType,
          specCode: submittedMetadata.specCode,
          lineNo: lineNo.trim(),
          jointNo: jointNo.trim(),
          materialProcess: materialProcess.trim(),
          inspector: inspector.trim(),
          projectSpecDocNo: activeSpec ? activeSpec.docNo : undefined,
          projectSpecRequirements: activeSpec ? activeSpec.requirements : undefined,
        }),
        signal: controller.signal,
      });

      const contentType = response.headers.get('content-type') || '';
      const rawResponseBody = await response.text();
      let data: InspectWeldApiResponse = {};

      if (rawResponseBody) {
        try {
          data = JSON.parse(rawResponseBody) as InspectWeldApiResponse;
        } catch {
          throw new Error(
            `서버에서 JSON이 아닌 응답을 반환했습니다 (HTTP ${response.status}, ${contentType || 'unknown'}). 페이지를 새로고침한 뒤 다시 시도해 주세요.`,
          );
        }
      }

      if (!response.ok) {
        throw new Error(data.error || `판독 요청에 실패했습니다. (HTTP ${response.status})`);
      }

      const resolvedMetadata = data.metadata ?? submittedMetadata;

      if (isValidInspectionResult(data.result)) {
        setInspectionResult(data.result);
        setInspectedMetadata(resolvedMetadata);
        recordHistoryItem(data.result, resolvedMetadata);
        return;
      }

      const candidateRawText = (data.rawText ?? data.text ?? '').trim();
      if (data.parseError && candidateRawText) {
        setInspectedMetadata(resolvedMetadata);
        setParseFallback({
          parseError: data.parseError,
          rawText: candidateRawText,
        });
        return;
      }

      if (candidateRawText) {
        const parsed = tryParseStructuredJson(candidateRawText);
        if (parsed.result) {
          setInspectionResult(parsed.result);
          setInspectedMetadata(resolvedMetadata);
          recordHistoryItem(parsed.result, resolvedMetadata);
        } else {
          setInspectedMetadata(resolvedMetadata);
          setParseFallback({
            parseError: parsed.parseError ?? '구조화된 JSON 파싱에 실패했습니다.',
            rawText: candidateRawText,
          });
        }
        return;
      }

      throw new Error('모델로부터 판독 결과를 받지 못했습니다.');
    } catch (error) {
      if (error instanceof Error && error.name === 'AbortError') {
        setErrorMessage(
          '요청 시간이 초과되었습니다 (30초). 네트워크 상태 또는 API 응답을 확인한 뒤 다시 시도해 주세요.',
        );
      } else if (error instanceof Error && error.message) {
        setErrorMessage(error.message);
      } else {
        setErrorMessage(String(error || '판독 요청 처리 중 알 수 없는 오류가 발생했습니다.'));
      }
    } finally {
      if (timeoutId !== undefined) {
        clearTimeout(timeoutId);
      }
      setIsLoading(false);
    }
  };

  const isAccept = inspectionResult?.judgment === 'ACCEPT';
  const currentTemplate = templates.find((t) => t.id === selectedTemplateId);
  const activeSpec = projectSpecs.find((s) => s.id === selectedProjectSpecId) ?? null;

  // 현재 판독 결과 데이터를 템플릿 플레이스홀더에 매핑
  const renderedCustomHtml =
    currentTemplate && inspectionResult
      ? renderTemplateHtml(
          currentTemplate.htmlContent,
          {
            ncrNo,
            date: issueDate,
            projectName,
            lineNo: inspectedMetadata?.lineNo || lineNo || '미기재',
            jointNo: inspectedMetadata?.jointNo || jointNo || '미기재',
            materialWeld: inspectedMetadata?.materialProcess || materialProcess || '미기재',
            specCode: inspectedMetadata?.projectSpecDocNo
              ? `Project Spec [${inspectedMetadata.projectSpecDocNo}] (우선 적용) / Ref: ${inspectedMetadata.specCode}`
              : inspectedMetadata?.specCode || specCode,
            inspector: inspectedMetadata?.inspector || inspector || '미기재',
            defectName: `${inspectionResult.defect_name_ko} (${inspectionResult.defect_name_en})`,
            observation: inspectionResult.observation,
            rootCause: inspectionResult.root_cause,
            correctiveAction: inspectionResult.corrective_action,
          },
          ncrPhotos,
        )
      : '';

  const photo1 = ncrPhotos.find((p) => p.slot === 1);
  const additionalPhotos = ncrPhotos.filter((p) => p.slot > 1 && p.url);

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      {/* 사진 슬롯 파일 선택기 (숨김) */}
      <input
        ref={slotPhotoFileInputRef}
        type="file"
        accept="image/*"
        onChange={handleSlotFileChange}
        className="sr-only"
        aria-hidden="true"
      />

      {/* 인쇄 스타일 정의: A4 단위 페이지 분할 및 사진 컨트롤 바 숨김 */}
      <style>{`
        @media print {
          @page {
            size: A4 portrait;
            margin: 8mm 10mm;
          }
          html, body {
            background: #ffffff !important;
            color: #000000 !important;
            margin: 0 !important;
            padding: 0 !important;
            -webkit-print-color-adjust: exact !important;
            print-color-adjust: exact !important;
          }
          .no-print, header, main {
            display: none !important;
          }
          .ncr-modal-overlay {
            position: static !important;
            background: transparent !important;
            padding: 0 !important;
            margin: 0 !important;
            display: block !important;
            overflow: visible !important;
          }
          .ncr-a4-page {
            page-break-after: always !important;
            break-after: page !important;
            box-shadow: none !important;
            border: 2px solid #0f172a !important;
            border-radius: 0 !important;
            margin: 0 0 20px 0 !important;
            padding: 8mm !important;
            width: 100% !important;
            max-width: 100% !important;
            min-height: 275mm !important;
            background: #ffffff !important;
          }
          .ncr-a4-page:last-child {
            page-break-after: avoid !important;
            break-after: avoid !important;
            margin-bottom: 0 !important;
          }
          .ncr-a4-sheet {
            box-shadow: none !important;
            border: 2px solid #0f172a !important;
            border-radius: 0 !important;
            margin: 0 0 20px 0 !important;
            padding: 7mm 8mm !important;
            width: 100% !important;
            max-width: 100% !important;
            min-height: auto !important;
          }
          input {
            border: none !important;
            background: transparent !important;
            padding: 0 !important;
          }
        }
      `}</style>

      <header className="border-b border-slate-200 bg-white no-print">
        <div className="mx-auto flex max-w-4xl items-center justify-between gap-3 px-3.5 py-3 sm:px-6 sm:py-4">
          <div className="flex items-center gap-2.5 min-w-0">
            <h1 className="text-base sm:text-lg font-bold tracking-tight text-slate-900 truncate">
              배관 용접 VT 판독기
            </h1>
            <span className="hidden md:inline-flex items-center rounded-md bg-blue-50 px-2 py-0.5 text-xs font-medium text-blue-700 border border-blue-200">
              VT Level II · CWI 판독 엔진
            </span>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setIsClonerModalOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-md border border-blue-600 bg-blue-50 px-2.5 py-1.5 text-xs font-semibold text-blue-700 transition-colors hover:bg-blue-100 whitespace-nowrap"
            >
              <Sparkles className="h-3.5 w-3.5 text-blue-600" aria-hidden="true" />
              <span>양식 불러오기</span>
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-4xl px-3.5 py-5 sm:px-6 sm:py-8 no-print">
        <div className="space-y-5 sm:space-y-6">
          <section
            aria-labelledby="metadata-section-title"
            className="rounded-lg border border-slate-200 bg-white p-4 sm:p-6"
          >
            <div className="pb-4 border-b border-slate-100">
              <h2 id="metadata-section-title" className="text-base font-semibold text-slate-900">
                1. 현장 검측 기본 정보 입력
              </h2>
              <p className="mt-1 text-xs text-slate-500">
                선택한 적용 규격의 허용 공차와 현장 정보가 AI 육안검사 판독 기준에 반영됩니다. (식별 정보 미입력 시 &apos;미기재&apos; 처리)
              </p>
            </div>

            <div className="mt-5 space-y-4">
              <div>
                <label
                  htmlFor="spec-code-select"
                  className="block text-xs font-semibold text-slate-700"
                >
                  적용 규격 (Code / Specification)
                </label>
                <select
                  id="spec-code-select"
                  value={specCode}
                  onChange={(e) => setSpecCode(e.target.value as SpecCode)}
                  disabled={isLoading}
                  className="mt-1.5 block w-full rounded-md border border-slate-300 bg-white px-3.5 py-2.5 text-sm font-medium text-slate-900 transition-colors hover:border-slate-400 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20 disabled:cursor-not-allowed disabled:bg-slate-100 disabled:text-slate-500"
                >
                  {SPEC_CODE_OPTIONS.map((option) => (
                    <option key={option} value={option}>
                      {option}
                    </option>
                  ))}
                </select>
              </div>

              {/* Stage 7: 프로젝트 시방서(Project Spec) 최우선 적용 영역 */}
              <div className="rounded-lg border border-amber-300 bg-amber-50/50 p-4 transition-all">
                <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-amber-200">
                  <div className="flex items-center gap-2">
                    <span className="flex h-6 w-6 items-center justify-center rounded bg-amber-500 text-white font-bold text-xs">
                      ★
                    </span>
                    <div>
                      <h3 className="text-xs font-bold text-slate-900 flex items-center gap-2">
                        프로젝트 시방서(Project Spec) 최우선 적용
                      </h3>
                      <p className="text-[11px] text-slate-600">
                        발주처/현장 특별 시방 기준을 등록하면 일반 코드보다 1순위로 강제 판정합니다.
                      </p>
                    </div>
                  </div>

                  {/* 최우선 적용 배지 */}
                  {selectedProjectSpecId !== 'none' && activeSpec ? (
                    <span className="inline-flex items-center gap-1 rounded-full bg-amber-500 px-2.5 py-0.5 text-[11px] font-bold text-white shadow-xs">
                      ★ 최우선 적용 중: 프로젝트 시방서 (일반 코드보다 우선)
                    </span>
                  ) : (
                    <span className="inline-flex items-center rounded-full bg-slate-200 px-2.5 py-0.5 text-[11px] font-medium text-slate-600">
                      일반 규격 단독 적용 중
                    </span>
                  )}
                </div>

                <div className="mt-3 flex flex-wrap items-center gap-2">
                  <div className="flex-1 min-w-[200px]">
                    <select
                      value={selectedProjectSpecId}
                      onChange={(e) => setSelectedProjectSpecId(e.target.value)}
                      disabled={isLoading}
                      className="w-full rounded-md border border-amber-300 bg-white px-3 py-2 text-xs font-semibold text-slate-900 shadow-xs focus:border-amber-600 focus:outline-none"
                    >
                      <option value="none">적용 안 함 (일반 표준 규격만 단독 적용)</option>
                      {projectSpecs.map((spec) => (
                        <option key={spec.id} value={spec.id}>
                          [{spec.docNo}] {spec.name}
                        </option>
                      ))}
                    </select>
                  </div>

                  <button
                    type="button"
                    onClick={() => handleOpenSpecModal()}
                    className="inline-flex items-center gap-1.5 rounded-md border border-amber-600 bg-amber-500 px-3 py-2 text-xs font-bold text-white shadow-xs hover:bg-amber-600 transition-colors shrink-0"
                  >
                    <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>새 시방서 등록 / AI 분석</span>
                  </button>
                </div>

                {/* 현재 선택된 시방서 세부 내용 카드 */}
                {selectedProjectSpecId !== 'none' && activeSpec && (
                  <div className="mt-3 rounded-md border border-amber-200 bg-white p-3 text-xs">
                    <div className="flex items-center justify-between gap-2 border-b border-slate-100 pb-2 mb-2">
                      <div className="flex items-center gap-2">
                        <span className="font-mono font-bold text-amber-800 bg-amber-100 px-2 py-0.5 rounded text-[11px]">
                          Doc No: {activeSpec.docNo}
                        </span>
                        <span className="font-semibold text-slate-900">{activeSpec.name}</span>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => handleOpenSpecModal(activeSpec)}
                          className="text-[11px] font-semibold text-blue-700 hover:text-blue-900 hover:underline px-1.5 py-0.5"
                        >
                          [조항 수정 / 편집]
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteProjectSpec(activeSpec.id)}
                          className="text-[11px] font-semibold text-rose-600 hover:text-rose-800 hover:underline px-1.5 py-0.5"
                        >
                          [삭제]
                        </button>
                        <button
                          type="button"
                          onClick={() => setSelectedProjectSpecId('none')}
                          className="text-[11px] font-semibold text-slate-500 hover:text-slate-700 hover:underline px-1.5 py-0.5"
                        >
                          [해제]
                        </button>
                      </div>
                    </div>

                    <div className="space-y-1">
                      <div className="text-[11px] font-bold text-slate-700">핵심 육안검사(VT) 최우선 기준:</div>
                      <pre className="whitespace-pre-wrap font-sans text-xs leading-relaxed text-slate-800 bg-amber-50/40 p-2 rounded border border-amber-100 max-h-36 overflow-y-auto">
                        {activeSpec.requirements}
                      </pre>
                    </div>
                    <div className="mt-2 text-[10px] text-amber-900 flex items-center gap-1 font-medium">
                      <span>※ 판독 시 위 시방서 기준이 일반 규격({specCode})보다 1순위로 최우선 적용됩니다.</span>
                    </div>
                  </div>
                )}
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label
                    htmlFor="line-no-input"
                    className="block text-xs font-medium text-slate-700"
                  >
                    Line No.
                  </label>
                  <input
                    id="line-no-input"
                    type="text"
                    value={lineNo}
                    onChange={(e) => setLineNo(e.target.value)}
                    disabled={isLoading}
                    placeholder='예: 6"-P-1042-A1A-H'
                    className="mt-1.5 block w-full rounded-md border border-slate-300 bg-white px-3 py-2 font-mono text-sm text-slate-900 placeholder:font-sans placeholder:text-slate-400 transition-colors hover:border-slate-400 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20 disabled:cursor-not-allowed disabled:bg-slate-100"
                  />
                </div>

                <div>
                  <label
                    htmlFor="joint-no-input"
                    className="block text-xs font-medium text-slate-700"
                  >
                    Joint No.
                  </label>
                  <input
                    id="joint-no-input"
                    type="text"
                    value={jointNo}
                    onChange={(e) => setJointNo(e.target.value)}
                    disabled={isLoading}
                    placeholder="예: FW-012"
                    className="mt-1.5 block w-full rounded-md border border-slate-300 bg-white px-3 py-2 font-mono text-sm text-slate-900 placeholder:font-sans placeholder:text-slate-400 transition-colors hover:border-slate-400 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20 disabled:cursor-not-allowed disabled:bg-slate-100"
                  />
                </div>

                <div>
                  <label
                    htmlFor="material-process-input"
                    className="block text-xs font-medium text-slate-700"
                  >
                    재질 / 용접법
                  </label>
                  <input
                    id="material-process-input"
                    type="text"
                    value={materialProcess}
                    onChange={(e) => setMaterialProcess(e.target.value)}
                    disabled={isLoading}
                    placeholder="예: STS 316L / GTAW 또는 Carbon Steel / SMAW"
                    className="mt-1.5 block w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 transition-colors hover:border-slate-400 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20 disabled:cursor-not-allowed disabled:bg-slate-100"
                  />
                </div>

                <div>
                  <label
                    htmlFor="inspector-input"
                    className="block text-xs font-medium text-slate-700"
                  >
                    검사원 성명 (Inspector)
                  </label>
                  <input
                    id="inspector-input"
                    type="text"
                    value={inspector}
                    onChange={(e) => setInspector(e.target.value)}
                    disabled={isLoading}
                    placeholder="예: 홍길동"
                    className="mt-1.5 block w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 transition-colors hover:border-slate-400 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20 disabled:cursor-not-allowed disabled:bg-slate-100"
                  />
                </div>
              </div>
            </div>
          </section>

          <section
            aria-labelledby="upload-section-title"
            className="rounded-lg border border-slate-200 bg-white p-4 sm:p-6"
          >
            <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-slate-100">
              <div>
                <h2 id="upload-section-title" className="text-base font-semibold text-slate-900">
                  2. 용접부 사진 첨부
                </h2>
                {selectedFile ? (
                  <p className="mt-1 text-xs text-slate-500 font-mono tabular-nums">
                    {selectedFile.name} · {formatFileSize(selectedFile.size)}
                  </p>
                ) : (
                  <p className="mt-1 text-xs text-slate-500">
                    배관 용접부 사진 1장을 선택하거나 아래 영역에 끌어다 놓으세요.
                  </p>
                )}
              </div>

              <div>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/*"
                  onChange={handleFileChange}
                  className="sr-only"
                  aria-label="배관 용접부 이미지 파일 선택"
                />
                <button
                  type="button"
                  onClick={handleOpenFilePicker}
                  disabled={isLoading}
                  className="inline-flex items-center gap-2 rounded-md border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-50 hover:text-slate-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 disabled:cursor-not-allowed disabled:opacity-50 whitespace-nowrap shrink-0"
                >
                  <ImagePlus className="h-4 w-4 text-slate-500" aria-hidden="true" />
                  <span>{selectedFile ? '다른 사진 선택' : '용접 사진 업로드'}</span>
                </button>
              </div>
            </div>

            <div
              onDragOver={handleDragOver}
              onDragLeave={handleDragLeave}
              onDrop={handleDrop}
              className={`mt-5 flex min-h-[300px] items-center justify-center rounded-md border transition-colors ${
                isDragging
                  ? 'border-blue-500 bg-blue-50/40'
                  : 'border-slate-200 bg-slate-100/70'
              }`}
            >
              {previewUrl ? (
                <img
                  src={previewUrl}
                  alt="첨부된 배관 용접부 사진 미리보기"
                  referrerPolicy="no-referrer"
                  className="max-h-[440px] w-full rounded-md object-contain p-2"
                />
              ) : (
                <button
                  type="button"
                  onClick={handleOpenFilePicker}
                  disabled={isLoading}
                  className="flex flex-col items-center justify-center gap-2 px-6 py-12 text-center text-slate-500 transition-colors hover:text-slate-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600"
                >
                  <ImagePlus className="h-8 w-8 text-slate-400" aria-hidden="true" />
                  <span className="text-sm font-medium text-slate-700">
                    클릭하여 용접부 사진 1장 첨부
                  </span>
                  <span className="text-xs text-slate-500">
                    JPG, PNG, WEBP 등 일반 이미지 파일 지원
                  </span>
                </button>
              )}
            </div>

            <div className="mt-5 flex justify-end">
              <button
                type="button"
                onClick={handleInspect}
                disabled={!selectedFile || isLoading}
                className="w-full sm:w-auto inline-flex min-h-[48px] items-center justify-center gap-2 rounded-md bg-blue-700 px-6 py-3 text-sm font-bold text-white shadow-md transition-colors hover:bg-blue-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 disabled:cursor-not-allowed disabled:bg-slate-300 disabled:text-slate-500 disabled:shadow-none whitespace-nowrap"
              >
                {isLoading ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                    <span>용접 결함 판독 중...</span>
                  </>
                ) : (
                  <>
                    <ScanSearch className="h-4 w-4" aria-hidden="true" />
                    <span>용접 결함 판독 실행</span>
                  </>
                )}
              </button>
            </div>
          </section>

          <section
            aria-labelledby="result-section-title"
            aria-live="polite"
            className="rounded-lg border border-slate-200 bg-white p-4 sm:p-6"
          >
            <h2
              id="result-section-title"
              className="pb-4 border-b border-slate-100 text-base font-semibold text-slate-900"
            >
              3. 배관 용접 VT 판정 결과
            </h2>

            <div className="mt-5">
              {isLoading ? (
                <div className="flex items-center gap-3 rounded-md border border-slate-200 bg-slate-50 px-5 py-6 text-sm text-slate-600">
                  <Loader2 className="h-4 w-4 animate-spin text-blue-700 shrink-0" aria-hidden="true" />
                  <span>{specCode} 기준으로 용접부 사진을 판독하고 있습니다...</span>
                </div>
              ) : errorMessage ? (
                <div
                  role="alert"
                  className="flex items-start gap-3 rounded-md border border-rose-200 bg-rose-50 px-5 py-4 text-sm text-rose-800"
                >
                  <AlertCircle className="mt-0.5 h-4 w-4 text-rose-600 shrink-0" aria-hidden="true" />
                  <pre className="whitespace-pre-wrap break-words font-sans leading-6">
                    {errorMessage}
                  </pre>
                </div>
              ) : parseFallback ? (
                <div className="space-y-4">
                  <div
                    role="alert"
                    className="flex items-start gap-3 rounded-md border border-amber-200 bg-amber-50 px-5 py-4 text-sm text-amber-900"
                  >
                    <AlertTriangle
                      className="mt-0.5 h-4 w-4 text-amber-600 shrink-0"
                      aria-hidden="true"
                    />
                    <div className="space-y-1">
                      <p className="font-semibold">
                        구조화 JSON 파싱 중 오류가 발생하여 원본 응답을 표시합니다.
                      </p>
                      <p className="text-xs text-amber-800 font-mono break-all">
                        {parseFallback.parseError}
                      </p>
                    </div>
                  </div>
                  <div className="rounded-md border border-slate-200 bg-slate-50 p-5">
                    <p className="mb-2 text-xs font-medium text-slate-500">모델 원본 응답</p>
                    <pre className="whitespace-pre-wrap break-words font-mono text-xs leading-6 text-slate-800">
                      {parseFallback.rawText}
                    </pre>
                  </div>
                </div>
              ) : inspectionResult ? (
                <div className="overflow-hidden rounded-md border border-slate-200 bg-white">
                  <div
                    className={`flex flex-wrap items-center justify-between gap-4 border-b px-5 py-4 ${
                      isAccept
                        ? 'border-emerald-200 bg-emerald-50/70'
                        : 'border-rose-200 bg-rose-50/70'
                    }`}
                  >
                    <div className="flex flex-wrap items-center gap-3">
                      <span
                        className={`inline-flex items-center gap-1.5 rounded-md border px-3 py-1 text-sm font-bold tracking-tight whitespace-nowrap shrink-0 ${
                          isAccept
                            ? 'border-emerald-300 bg-emerald-600 text-white'
                            : 'border-rose-300 bg-rose-600 text-white'
                        }`}
                      >
                        {isAccept ? (
                          <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
                        ) : (
                          <XCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
                        )}
                        <span>{isAccept ? 'ACCEPT · 합격' : 'REJECT · 불합격'}</span>
                      </span>
                      <div className="min-w-0">
                        <p className="text-base font-semibold text-slate-900">
                          {inspectionResult.defect_name_ko}
                        </p>
                        <p className="text-xs font-mono text-slate-600">
                          {inspectionResult.defect_name_en}
                        </p>
                      </div>
                    </div>
                  </div>

                  {inspectedMetadata && (
                    <div className="grid grid-cols-2 gap-x-6 gap-y-3 border-b border-slate-200 bg-slate-50/80 px-5 py-3.5 text-xs sm:grid-cols-4">
                      <div>
                        <span className="block text-slate-500">Line No.</span>
                        <span className="mt-0.5 block font-mono font-medium text-slate-900 break-all">
                          {inspectedMetadata.lineNo}
                        </span>
                      </div>
                      <div>
                        <span className="block text-slate-500">Joint No.</span>
                        <span className="mt-0.5 block font-mono font-medium text-slate-900 break-all">
                          {inspectedMetadata.jointNo}
                        </span>
                      </div>
                      <div>
                        <span className="block text-slate-500">재질 / 용접법</span>
                        <span className="mt-0.5 block font-medium text-slate-900 break-words">
                          {inspectedMetadata.materialProcess}
                        </span>
                      </div>
                      <div>
                        <span className="block text-slate-500">검사원</span>
                        <span className="mt-0.5 block font-medium text-slate-900 break-words">
                          {inspectedMetadata.inspector}
                        </span>
                      </div>
                    </div>
                  )}

                  <dl className="divide-y divide-slate-200 text-sm">
                    <div className="grid grid-cols-1 gap-1 px-5 py-4 sm:grid-cols-4 sm:gap-4">
                      <dt className="font-medium text-slate-500">판정</dt>
                      <dd className="sm:col-span-3 font-semibold text-slate-900">
                        <span className={isAccept ? 'text-emerald-700' : 'text-rose-700'}>
                          {inspectionResult.judgment}
                        </span>
                        <span className="ml-2 text-xs font-normal text-slate-500">
                          ({isAccept ? '육안검사 합격' : '육안검사 불합격'})
                        </span>
                      </dd>
                    </div>

                    <div className="grid grid-cols-1 gap-1 px-5 py-4 sm:grid-cols-4 sm:gap-4">
                      <dt className="font-medium text-slate-500">결함명 (국문 / 영문)</dt>
                      <dd className="sm:col-span-3 space-y-1">
                        <p className="font-medium text-slate-900">{inspectionResult.defect_name_ko}</p>
                        <p className="font-mono text-xs text-slate-600">
                          {inspectionResult.defect_name_en}
                        </p>
                      </dd>
                    </div>

                    <div className="grid grid-cols-1 gap-1 px-5 py-4 sm:grid-cols-4 sm:gap-4">
                      <dt className="font-medium text-slate-500">적용 규격</dt>
                      <dd className="sm:col-span-3 space-y-1">
                        {inspectedMetadata?.projectSpecDocNo && (
                          <div className="inline-flex items-center gap-1 rounded bg-amber-500/10 px-2 py-0.5 text-xs font-bold text-amber-800 border border-amber-300 mb-1">
                            ★ 최우선 적용: 프로젝트 시방서 [{inspectedMetadata.projectSpecDocNo}]
                          </div>
                        )}
                        {inspectedMetadata && (
                          <p className="font-semibold text-slate-900">{inspectedMetadata.specCode}</p>
                        )}
                        <p className="font-mono text-[13px] leading-6 text-slate-700">
                          {inspectionResult.code_reference}
                        </p>
                      </dd>
                    </div>

                    <div className="grid grid-cols-1 gap-1 px-5 py-4 sm:grid-cols-4 sm:gap-4">
                      <dt className="font-medium text-slate-500">관찰 소견</dt>
                      <dd className="sm:col-span-3 leading-7 text-slate-900">
                        {inspectionResult.observation}
                      </dd>
                    </div>

                    <div className="grid grid-cols-1 gap-1 px-5 py-4 sm:grid-cols-4 sm:gap-4">
                      <dt className="font-medium text-slate-500">추정 원인</dt>
                      <dd className="sm:col-span-3 leading-7 text-slate-900">
                        {inspectionResult.root_cause}
                      </dd>
                    </div>

                    <div className="grid grid-cols-1 gap-1 px-5 py-4 sm:grid-cols-4 sm:gap-4">
                      <dt className="font-medium text-slate-500">시정 조치</dt>
                      <dd className="sm:col-span-3 leading-7 text-slate-900">
                        {inspectionResult.corrective_action}
                      </dd>
                    </div>

                    <div
                      className={`grid grid-cols-1 gap-1 px-5 py-4 sm:grid-cols-4 sm:gap-4 ${
                        isAccept ? 'bg-slate-50/60' : 'bg-rose-50/40'
                      }`}
                    >
                      <dt className="font-medium text-slate-500">NCR 요약</dt>
                      <dd
                        className={`sm:col-span-3 leading-7 font-medium ${
                          isAccept ? 'text-slate-800' : 'text-rose-900'
                        }`}
                      >
                        {inspectionResult.ncr_summary}
                      </dd>
                    </div>
                  </dl>

                  {/* 1. 판독 결과 카드 하단: NCR 보고서 미리보기 / 인쇄 버튼 */}
                  <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 border-t border-slate-200 bg-slate-50/80 px-4 py-3.5 sm:px-5 sm:py-4">
                    <div className="text-xs text-slate-500">
                      {isAccept ? (
                        <span>※ 검사 합격 건이며, 검측 이력 관리 및 품질 보관용 NCR/검사 서식을 출력할 수 있습니다.</span>
                      ) : (
                        <span className="font-semibold text-rose-700">
                          ※ 부적합(REJECT) 발생 건 — 회사 표준 A4 NCR 양식 발행 및 부서 결재 필요
                        </span>
                      )}
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setIsClonerModalOpen(true)}
                        className="flex-1 sm:flex-initial inline-flex items-center justify-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
                      >
                        <Sparkles className="h-3.5 w-3.5 text-blue-600" aria-hidden="true" />
                        <span>회사 양식 등록</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setIsNcrModalOpen(true)}
                        className="flex-1 sm:flex-initial inline-flex min-h-[44px] items-center justify-center gap-2 rounded-md bg-slate-900 px-4 py-2.5 text-sm font-semibold text-white shadow-xs transition-colors hover:bg-slate-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900 whitespace-nowrap"
                      >
                        <Printer className="h-4 w-4" aria-hidden="true" />
                        <span>NCR 보고서 미리보기 / 인쇄</span>
                      </button>
                    </div>
                  </div>
                </div>
              ) : (
                <div className="rounded-md border border-slate-200 bg-slate-50/50 px-5 py-8 text-center text-sm text-slate-500">
                  적용 규격과 현장 정보를 확인한 뒤 용접 사진을 첨부하고 [용접 결함 판독 실행] 버튼을 누르면 구조화된 QC 판정 결과 카드가 표시됩니다.
                </div>
              )}
            </div>
          </section>

          {/* 4. 금일 육안검사(VT) 이력 누적 및 CSV(엑셀) 다운로드 섹션 */}
          <section
            aria-labelledby="history-section-title"
            className="rounded-lg border border-slate-200 bg-white p-4 sm:p-6"
          >
            <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-slate-100">
              <div>
                <div className="flex items-center gap-2.5">
                  <h2 id="history-section-title" className="text-base font-semibold text-slate-900">
                    4. 금일 육안검사(VT) 이력 리스트
                  </h2>
                  <span className="rounded-full bg-blue-100 px-2.5 py-0.5 text-xs font-semibold text-blue-800 font-mono">
                    {history.length}건
                  </span>
                </div>
                <p className="mt-1 text-xs text-slate-500">
                  판독이 실행될 때마다 브라우저 로컬 저장소(localStorage)에 자동 누적되며, 엑셀 호환 CSV로 내보낼 수 있습니다.
                </p>
              </div>

              <div className="flex items-center gap-2">
                {history.length > 0 && (
                  <button
                    type="button"
                    onClick={handleClearAllHistory}
                    className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-600 transition-colors hover:bg-rose-50 hover:text-rose-700 hover:border-rose-200"
                  >
                    <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>전체 삭제</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={handleExportCsv}
                  disabled={history.length === 0}
                  className="inline-flex items-center gap-2 rounded-md bg-emerald-700 px-4 py-2 text-sm font-semibold text-white shadow-xs transition-colors hover:bg-emerald-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-700 disabled:cursor-not-allowed disabled:bg-slate-300 disabled:text-slate-500 whitespace-nowrap shrink-0"
                >
                  <Download className="h-4 w-4" aria-hidden="true" />
                  <span>검사 이력 CSV(엑셀) 다운로드</span>
                </button>
              </div>
            </div>

            <div className="mt-5">
              {history.length === 0 ? (
                <div className="rounded-md border border-slate-200 bg-slate-50/50 px-5 py-8 text-center text-sm text-slate-500">
                  아직 누적된 육안검사 이력이 없습니다. 상단에서 판독을 진행하면 자동으로 기록됩니다.
                </div>
              ) : (
                <div className="overflow-x-auto rounded-md border border-slate-200">
                  <table className="w-full text-left text-xs text-slate-700 divide-y divide-slate-200">
                    <thead className="bg-slate-50 text-[11px] font-semibold text-slate-600 uppercase tracking-wider">
                      <tr>
                        <th scope="col" className="px-3.5 py-2.5 whitespace-nowrap">일시</th>
                        <th scope="col" className="px-3.5 py-2.5 whitespace-nowrap">Line No.</th>
                        <th scope="col" className="px-3.5 py-2.5 whitespace-nowrap">Joint No.</th>
                        <th scope="col" className="px-3.5 py-2.5 whitespace-nowrap">재질 / 용접법</th>
                        <th scope="col" className="px-3.5 py-2.5 whitespace-nowrap">적용 규격</th>
                        <th scope="col" className="px-3.5 py-2.5 whitespace-nowrap">판정</th>
                        <th scope="col" className="px-3.5 py-2.5 min-w-[150px]">결함명</th>
                        <th scope="col" className="px-3.5 py-2.5 min-w-[200px]">시정 조치</th>
                        <th scope="col" className="px-3 py-2.5 text-center whitespace-nowrap">관리</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200 bg-white">
                      {history.map((item) => (
                        <tr key={item.id} className="hover:bg-slate-50/80 transition-colors">
                          <td className="px-3.5 py-2.5 font-mono text-[11px] text-slate-500 whitespace-nowrap">
                            {item.timestamp}
                          </td>
                          <td className="px-3.5 py-2.5 font-mono font-medium text-slate-900 whitespace-nowrap">
                            {item.lineNo}
                          </td>
                          <td className="px-3.5 py-2.5 font-mono font-medium text-slate-900 whitespace-nowrap">
                            {item.jointNo}
                          </td>
                          <td className="px-3.5 py-2.5 text-slate-800 whitespace-nowrap">
                            {item.materialProcess}
                          </td>
                          <td className="px-3.5 py-2.5 text-slate-700 whitespace-nowrap text-[11px]">
                            {item.projectSpecDocNo ? (
                              <div>
                                <span className="font-bold text-amber-700">[{item.projectSpecDocNo}]</span>
                                <span className="block text-[10px] text-slate-500">{item.specCode}</span>
                              </div>
                            ) : (
                              item.specCode
                            )}
                          </td>
                          <td className="px-3.5 py-2.5 whitespace-nowrap">
                            <span
                              className={`inline-flex items-center px-2 py-0.5 rounded text-[11px] font-bold ${
                                item.judgment === 'ACCEPT'
                                  ? 'bg-emerald-100 text-emerald-800'
                                  : 'bg-rose-100 text-rose-800'
                              }`}
                            >
                              {item.judgment}
                            </span>
                          </td>
                          <td className="px-3.5 py-2.5 text-slate-900 font-medium break-words">
                            {item.defectName}
                          </td>
                          <td className="px-3.5 py-2.5 text-slate-600 leading-relaxed break-words">
                            {item.correctiveAction}
                          </td>
                          <td className="px-3 py-2.5 text-center whitespace-nowrap">
                            <button
                              type="button"
                              onClick={() => handleDeleteHistoryItem(item.id)}
                              title="이력 삭제"
                              className="inline-flex items-center justify-center p-1.5 rounded text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition-colors"
                            >
                              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                              <span className="sr-only">삭제</span>
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </section>
        </div>
      </main>

      {/* 2 & 3. 회사 표준 A4 NCR 보고서 미리보기 모달 및 인쇄 서식 */}
      {isNcrModalOpen && inspectionResult && (
        <div className="ncr-modal-overlay fixed inset-0 z-50 overflow-y-auto bg-slate-900/80 backdrop-blur-xs flex flex-col items-center justify-start py-3 px-2 sm:py-6 sm:px-6">
          {/* 모달 상단 조작 바 (화면 전용, 인쇄 시 숨김) */}
          <div className="no-print mb-3 flex w-full max-w-[210mm] flex-wrap items-center justify-between gap-2.5 rounded-lg border border-slate-200 bg-white p-3 sm:p-4 shadow-xl">
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-blue-50 text-blue-700">
                <FileText className="h-5 w-5" aria-hidden="true" />
              </div>
              <div>
                <h3 className="text-sm font-bold text-slate-900">
                  A4 부적합 보고서 (NCR) 서식 미리보기 & 인쇄
                </h3>
                <p className="text-xs text-slate-500">
                  사진 클릭 및 [사진 추가]로 사진대지를 구성하고, 문구 직접 수정(contentEditable) 후 출력할 수 있습니다.
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {/* 양식 선택 드롭다운 */}
              <div className="relative">
                <select
                  value={selectedTemplateId}
                  onChange={(e) => setSelectedTemplateId(e.target.value)}
                  className="rounded-md border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-800 shadow-xs focus:border-blue-600 focus:outline-none"
                  aria-label="NCR 양식 템플릿 선택"
                >
                  <option value="default">기본 표준 양식 (Default)</option>
                  {templates.map((tmpl) => (
                    <option key={tmpl.id} value={tmpl.id}>
                      {tmpl.name}
                    </option>
                  ))}
                </select>
              </div>

              {selectedTemplateId !== 'default' && (
                <button
                  type="button"
                  onClick={() => handleDeleteTemplate(selectedTemplateId)}
                  title="현재 선택된 회사 양식 삭제"
                  className="inline-flex items-center justify-center rounded-md border border-slate-300 bg-white p-2 text-slate-500 hover:text-rose-600 hover:bg-rose-50"
                >
                  <Trash2 className="h-4 w-4" aria-hidden="true" />
                  <span className="sr-only">양식 삭제</span>
                </button>
              )}

              {/* 사진 추가 버튼 */}
              <button
                type="button"
                onClick={handleAddPhotoSlot}
                className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 shadow-xs hover:bg-slate-50"
              >
                <Camera className="h-3.5 w-3.5 text-slate-600" aria-hidden="true" />
                <span>+ 사진 추가 ({ncrPhotos.length}장)</span>
              </button>

              <button
                type="button"
                onClick={() => setIsClonerModalOpen(true)}
                className="inline-flex items-center gap-1.5 rounded-md border border-blue-600 bg-blue-50 px-3 py-2 text-xs font-semibold text-blue-700 shadow-xs hover:bg-blue-100"
              >
                <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                <span>회사 양식 등록</span>
              </button>

              <button
                type="button"
                onClick={() => window.print()}
                className="inline-flex items-center gap-1.5 rounded-md bg-blue-700 px-3.5 py-2 text-xs font-semibold text-white shadow-xs transition-colors hover:bg-blue-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600"
              >
                <Printer className="h-3.5 w-3.5" aria-hidden="true" />
                <span>인쇄 / PDF 저장</span>
              </button>

              <button
                type="button"
                onClick={() => setIsNcrModalOpen(false)}
                className="inline-flex items-center gap-1 rounded-md border border-slate-300 bg-white px-2.5 py-2 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 hover:text-slate-900"
              >
                <X className="h-3.5 w-3.5" aria-hidden="true" />
                <span>닫기</span>
              </button>
            </div>
          </div>

          {/* 알림 안내 바 */}
          <div className="no-print mb-2 w-full max-w-[210mm] text-center text-xs text-amber-900 bg-amber-50 border border-amber-200 px-3 py-1.5 rounded-md">
            ✍️ <strong>직접 편집 & 사진 슬롯 관리</strong>: 사진을 클릭하거나 [사진 변경]을 눌러 현장 사진을 즉시 교체할 수 있으며, 텍스트를 클릭해 직접 오타를 수정할 수 있습니다.
          </div>

          {/* 양식 컨테이너: 기본 표준 양식 또는 복제된 회사 양식 */}
          {selectedTemplateId === 'default' || !currentTemplate ? (
            /* 기존 기본 표준 A4 양식 + 다중 사진 슬롯 */
            <div className="w-full max-w-[210mm] space-y-6">
              {/* 페이지 1: 기본 부적합 보고서 본문 */}
              <div
                contentEditable
                suppressContentEditableWarning
                className="ncr-a4-page w-full bg-white text-slate-900 border border-slate-300 shadow-2xl p-4 sm:p-8 font-sans focus:outline-none overflow-x-auto"
              >
                {/* 서식 헤더 */}
                <div className="border-b-2 border-slate-900 pb-3">
                  <div className="flex items-center justify-between text-[11px] text-slate-600">
                    <span className="font-semibold tracking-wider">QUALITY ASSURANCE & QC DIVISION</span>
                    <span className="font-mono">FORM NO. QA-QC-NCR-01 (REV.2)</span>
                  </div>
                  <div className="mt-2 text-center">
                    <h2 className="text-2xl font-black tracking-tight text-slate-950 sm:text-3xl">
                      NON-CONFORMANCE REPORT
                    </h2>
                    <p className="text-sm font-bold text-slate-700 mt-0.5">
                      부적합 보고서 (배관 용접 VT 육안검사)
                    </p>
                  </div>
                  <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs border-t border-slate-200 pt-2">
                    <div className="flex items-center gap-2">
                      <span className="font-semibold text-slate-700">NCR No.:</span>
                      <input
                        type="text"
                        value={ncrNo}
                        onChange={(e) => setNcrNo(e.target.value)}
                        className="font-mono font-bold text-slate-900 bg-slate-100/70 border border-slate-300 px-2 py-0.5 rounded text-xs print:border-none print:bg-transparent print:p-0"
                      />
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="font-semibold text-slate-700">발행일자 (Date):</span>
                      <input
                        type="date"
                        value={issueDate}
                        onChange={(e) => setIssueDate(e.target.value)}
                        className="font-mono font-medium text-slate-900 bg-slate-100/70 border border-slate-300 px-2 py-0.5 rounded text-xs print:border-none print:bg-transparent print:p-0"
                      />
                    </div>
                    <div>
                      <span
                        className={`inline-block px-2.5 py-0.5 rounded text-[11px] font-bold tracking-wider ${
                          isAccept
                            ? 'border border-emerald-600 text-emerald-800 bg-emerald-50'
                            : 'border border-rose-600 text-rose-800 bg-rose-50'
                        }`}
                      >
                        {isAccept ? 'ACCEPT (적합·기록용)' : 'REJECT (부적합·시정조치)'}
                      </span>
                    </div>
                  </div>
                </div>

                {/* 1. 기본 정보 표 */}
                <div className="mt-3.5">
                  <h3 className="text-xs font-bold text-slate-900 mb-1 flex items-center gap-1.5">
                    <span className="inline-block w-1.5 h-1.5 bg-slate-900"></span>
                    <span>1. 기본 정보 (General Information)</span>
                  </h3>
                  <table className="w-full border-collapse border border-slate-800 text-xs">
                    <tbody>
                      <tr>
                        <th className="w-28 border border-slate-800 bg-slate-100 p-2 text-left font-semibold text-slate-800">
                          Project Name
                        </th>
                        <td className="border border-slate-800 p-1.5">
                          <input
                            type="text"
                            value={projectName}
                            onChange={(e) => setProjectName(e.target.value)}
                            placeholder="프로젝트명을 입력하세요"
                            className="w-full bg-blue-50/40 border border-slate-300 px-2 py-1 rounded font-medium text-slate-900 text-xs focus:bg-white focus:border-blue-600 focus:outline-none print:border-none print:bg-transparent print:p-0 print:font-semibold"
                          />
                        </td>
                        <th className="w-28 border border-slate-800 bg-slate-100 p-2 text-left font-semibold text-slate-800">
                          적용 규격
                        </th>
                        <td className="border border-slate-800 p-2 font-mono text-slate-900">
                          {inspectedMetadata?.projectSpecDocNo ? (
                            <div>
                              <span className="font-bold text-amber-900">[시방서 최우선] {inspectedMetadata.projectSpecDocNo}</span>
                              <div className="text-[11px] text-slate-600">Ref: {inspectedMetadata?.specCode || specCode}</div>
                            </div>
                          ) : (
                            inspectedMetadata?.specCode || specCode
                          )}
                        </td>
                      </tr>
                      <tr>
                        <th className="border border-slate-800 bg-slate-100 p-2 text-left font-semibold text-slate-800">
                          Line No.
                        </th>
                        <td className="border border-slate-800 p-2 font-mono font-medium text-slate-900">
                          {inspectedMetadata?.lineNo || lineNo || '미기재'}
                        </td>
                        <th className="border border-slate-800 bg-slate-100 p-2 text-left font-semibold text-slate-800">
                          Joint No.
                        </th>
                        <td className="border border-slate-800 p-2 font-mono font-medium text-slate-900">
                          {inspectedMetadata?.jointNo || jointNo || '미기재'}
                        </td>
                      </tr>
                      <tr>
                        <th className="border border-slate-800 bg-slate-100 p-2 text-left font-semibold text-slate-800">
                          재질 / 용접법
                        </th>
                        <td className="border border-slate-800 p-2 text-slate-900">
                          {inspectedMetadata?.materialProcess || materialProcess || '미기재'}
                        </td>
                        <th className="border border-slate-800 bg-slate-100 p-2 text-left font-semibold text-slate-800">
                          검사원
                        </th>
                        <td className="border border-slate-800 p-2 font-medium text-slate-900">
                          {inspectedMetadata?.inspector || inspector || '미기재'}
                        </td>
                      </tr>
                    </tbody>
                  </table>
                </div>

                {/* 2. 부적합 내용 및 세부 소견 */}
                <div className="mt-3.5">
                  <h3 className="text-xs font-bold text-slate-900 mb-1 flex items-center gap-1.5">
                    <span className="inline-block w-1.5 h-1.5 bg-slate-900"></span>
                    <span>2. 부적합 내용 및 검측 소견 (Non-Conformance Details & Findings)</span>
                  </h3>

                  {/* 상단: 용접 사진 슬롯 1 + 결함 정보 */}
                  <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-12 border border-slate-800 p-2 bg-slate-50/50">
                    <div className="sm:col-span-5 flex flex-col items-center justify-center border border-slate-300 bg-white p-1 rounded-xs relative group">
                      {photo1?.url ? (
                        <>
                          <img
                            src={photo1.url}
                            alt="현장 용접부 육안 검측 사진"
                            onClick={() => {
                              activeSlotNumRef.current = 1;
                              slotPhotoFileInputRef.current?.click();
                            }}
                            className="max-h-40 w-full object-contain cursor-pointer"
                            title="클릭하여 사진 변경"
                          />
                          <div className="no-print mt-1.5 flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => {
                                activeSlotNumRef.current = 1;
                                slotPhotoFileInputRef.current?.click();
                              }}
                              className="rounded bg-slate-800 px-2 py-0.5 text-[10px] font-semibold text-white hover:bg-slate-700"
                            >
                              [사진 변경]
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDeletePhotoSlot(1)}
                              className="rounded bg-rose-600 px-2 py-0.5 text-[10px] font-semibold text-white hover:bg-rose-500"
                            >
                              [사진 삭제]
                            </button>
                          </div>
                        </>
                      ) : (
                        <div
                          onClick={() => {
                            activeSlotNumRef.current = 1;
                            slotPhotoFileInputRef.current?.click();
                          }}
                          className="cursor-pointer py-10 text-xs text-slate-400 hover:text-blue-600 flex flex-col items-center gap-1"
                        >
                          <Camera className="h-6 w-6 text-slate-300" />
                          <span>+ [Photo 1 클릭하여 사진 등록]</span>
                        </div>
                      )}
                      <span className="mt-1 text-[10px] text-slate-500 font-mono">
                        {photo1?.caption || '[첨부 1] 현장 용접부 VT 검측 사진'}
                      </span>
                    </div>

                    <div className="sm:col-span-7 flex flex-col justify-between space-y-1.5">
                      <div className="border border-slate-300 bg-white p-2 rounded-xs">
                        <span className="text-[10px] font-semibold text-slate-500 block uppercase">
                          Defect Name (결함명)
                        </span>
                        <p className="text-sm font-bold text-rose-700">
                          {inspectionResult.defect_name_ko}
                        </p>
                        <p className="text-xs font-mono text-slate-600">
                          {inspectionResult.defect_name_en}
                        </p>
                      </div>

                      <div className="border border-slate-300 bg-white p-2 rounded-xs">
                        <span className="text-[10px] font-semibold text-slate-500 block uppercase">
                          Code Reference (적용 규격 및 조항)
                        </span>
                        <p className="text-xs font-mono leading-relaxed text-slate-800">
                          {inspectionResult.code_reference}
                        </p>
                      </div>

                      <div className="border border-slate-300 bg-white p-2 rounded-xs">
                        <span className="text-[10px] font-semibold text-slate-500 block uppercase">
                          NCR Summary (부적합 요약)
                        </span>
                        <p className="text-xs font-medium text-slate-900 leading-snug">
                          {inspectionResult.ncr_summary}
                        </p>
                      </div>
                    </div>
                  </div>

                  {/* 하단 세부 소견 표 */}
                  <table className="w-full border-collapse border border-slate-800 text-xs mt-2">
                    <tbody>
                      <tr>
                        <th className="w-28 border border-slate-800 bg-slate-100 p-2 text-left font-semibold text-slate-800 align-top">
                          관찰 소견
                          <span className="block text-[10px] font-normal text-slate-500">(Observation)</span>
                        </th>
                        <td className="border border-slate-800 p-2 leading-relaxed text-slate-900">
                          {inspectionResult.observation}
                        </td>
                      </tr>
                      <tr>
                        <th className="border border-slate-800 bg-slate-100 p-2 text-left font-semibold text-slate-800 align-top">
                          추정 원인
                          <span className="block text-[10px] font-normal text-slate-500">(Root Cause)</span>
                        </th>
                        <td className="border border-slate-800 p-2 leading-relaxed text-slate-900">
                          {inspectionResult.root_cause}
                        </td>
                      </tr>
                      <tr>
                        <th className="border border-slate-800 bg-slate-100 p-2 text-left font-semibold text-slate-800 align-top">
                          시정 조치 방안
                          <span className="block text-[10px] font-normal text-slate-500">(Corrective Action)</span>
                        </th>
                        <td className="border border-slate-800 p-2 leading-relaxed text-slate-900">
                          {inspectionResult.corrective_action}
                        </td>
                      </tr>
                    </tbody>
                  </table>
                </div>

                {/* 3. 결재란 */}
                <div className="mt-3.5">
                  <h3 className="text-xs font-bold text-slate-900 mb-1 flex items-center gap-1.5">
                    <span className="inline-block w-1.5 h-1.5 bg-slate-900"></span>
                    <span>3. 결재 및 서명 (Review & Approvals)</span>
                  </h3>
                  <table className="w-full border-collapse border border-slate-800 text-xs text-center">
                    <thead>
                      <tr className="bg-slate-100">
                        <th className="w-1/3 border border-slate-800 p-1.5 font-semibold text-slate-800">
                          Prepared by (작성자)
                        </th>
                        <th className="w-1/3 border border-slate-800 p-1.5 font-semibold text-slate-800">
                          Reviewed by (검토자)
                        </th>
                        <th className="w-1/3 border border-slate-800 p-1.5 font-semibold text-slate-800">
                          Approved by (승인자)
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      <tr>
                        <td className="border border-slate-800 p-1 text-[11px] text-slate-500">
                          QC Inspector (검사원)
                        </td>
                        <td className="border border-slate-800 p-1 text-[11px] text-slate-500">
                          QA/QC Manager (품질관리책임자)
                        </td>
                        <td className="border border-slate-800 p-1 text-[11px] text-slate-500">
                          Client / Supervision (발주처/감리원)
                        </td>
                      </tr>
                      <tr className="h-16">
                        <td className="border border-slate-800 p-2 align-bottom">
                          <div className="flex items-center justify-between text-xs px-2">
                            <span className="font-semibold text-slate-900">
                              {inspectedMetadata?.inspector || inspector || '검사원'}
                            </span>
                            <span className="text-[10px] text-slate-400 border border-slate-300 px-1 py-0.5 rounded">
                              (서명 / Sign)
                            </span>
                          </div>
                        </td>
                        <td className="border border-slate-800 p-2 align-bottom">
                          <div className="flex items-center justify-end text-xs px-2">
                            <span className="text-[10px] text-slate-400 border border-slate-300 px-1 py-0.5 rounded">
                              (서명 / Sign)
                            </span>
                          </div>
                        </td>
                        <td className="border border-slate-800 p-2 align-bottom">
                          <div className="flex items-center justify-end text-xs px-2">
                            <span className="text-[10px] text-slate-400 border border-slate-300 px-1 py-0.5 rounded">
                              (서명 / Sign)
                            </span>
                          </div>
                        </td>
                      </tr>
                      <tr>
                        <td className="border border-slate-800 p-1 text-[11px] text-slate-600 font-mono">
                          Date: {issueDate}
                        </td>
                        <td className="border border-slate-800 p-1 text-[11px] text-slate-400 font-mono">
                          Date: 202&nbsp;&nbsp;.&nbsp;&nbsp;&nbsp;&nbsp;.&nbsp;&nbsp;&nbsp;&nbsp;.
                        </td>
                        <td className="border border-slate-800 p-1 text-[11px] text-slate-400 font-mono">
                          Date: 202&nbsp;&nbsp;.&nbsp;&nbsp;&nbsp;&nbsp;.&nbsp;&nbsp;&nbsp;&nbsp;.
                        </td>
                      </tr>
                    </tbody>
                  </table>
                </div>

                {/* 안내문구 */}
                <div className="mt-3 text-[10px] text-slate-400 flex items-center justify-between border-t border-slate-200 pt-1 font-mono">
                  <span>* 본 부적합 보고서는 현장 배관 용접부 AI 육안검사(VT) 정밀 판독 결과에 근거하여 발행되었습니다.</span>
                  <span>Page 1 of {additionalPhotos.length > 0 ? 2 : 1}</span>
                </div>
              </div>

              {/* 페이지 2: 현장 추가 증빙 사진대지 (사진이 2장 이상일 때 자동 출력) */}
              {additionalPhotos.length > 0 && (
                <div
                  contentEditable
                  suppressContentEditableWarning
                  className="ncr-a4-page w-full bg-white text-slate-900 border border-slate-300 shadow-2xl p-4 sm:p-8 font-sans focus:outline-none overflow-x-auto"
                >
                  <div className="border-b-2 border-slate-900 pb-2 mb-4 flex justify-between items-center">
                    <div>
                      <h3 className="text-base font-bold text-slate-950">
                        현장 추가 증빙 사진대지 (Photo Attachment Sheet)
                      </h3>
                      <p className="text-xs text-slate-500">배관 전경, 상세 결함 부위, 마킹 및 보수 사진</p>
                    </div>
                    <span className="text-xs font-mono font-semibold text-slate-700">NCR No. {ncrNo}</span>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    {additionalPhotos.map((p) => (
                      <div
                        key={p.id}
                        className="border border-slate-300 bg-slate-50 p-2.5 rounded-sm text-center relative group"
                      >
                        <div className="flex items-center justify-center min-h-[160px] max-h-[220px] bg-white border border-slate-200 rounded p-1">
                          <img
                            src={p.url}
                            alt={`Photo ${p.slot}`}
                            onClick={() => {
                              activeSlotNumRef.current = p.slot;
                              slotPhotoFileInputRef.current?.click();
                            }}
                            className="max-h-[200px] w-full object-contain cursor-pointer"
                            title="클릭하여 사진 변경"
                          />
                        </div>

                        <div className="no-print mt-2 flex items-center justify-center gap-2">
                          <button
                            type="button"
                            onClick={() => {
                              activeSlotNumRef.current = p.slot;
                              slotPhotoFileInputRef.current?.click();
                            }}
                            className="rounded bg-slate-800 px-2.5 py-1 text-xs font-semibold text-white hover:bg-slate-700"
                          >
                            [사진 변경]
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeletePhotoSlot(p.slot)}
                            className="rounded bg-rose-600 px-2.5 py-1 text-xs font-semibold text-white hover:bg-rose-500"
                          >
                            [사진 삭제]
                          </button>
                        </div>

                        <p className="mt-2 text-xs font-medium text-slate-700 font-mono">
                          {p.caption}
                        </p>
                      </div>
                    ))}
                  </div>

                  <div className="mt-6 text-[10px] text-slate-400 flex items-center justify-between border-t border-slate-200 pt-1 font-mono">
                    <span>* 증빙 사진대지는 발주처 및 품질 검사원 확인용으로 첨부되었습니다.</span>
                    <span>Page 2 of 2</span>
                  </div>
                </div>
              )}
            </div>
          ) : (
            /* 동적 복제된 회사 양식 렌더링 (다중 페이지 및 사진 슬롯 자동/수동 제어 지원) */
            <div
              contentEditable
              suppressContentEditableWarning
              onClick={handleCustomContainerClick}
              className="w-full max-w-[210mm] focus:outline-none overflow-x-auto"
              dangerouslySetInnerHTML={{__html: renderedCustomHtml}}
            />
          )}
        </div>
      )}

      {/* 회사 표준 NCR 양식 다중 페이지 등록 / 변환 모달 (Stage 6) */}
      {isClonerModalOpen && (
        <div className="fixed inset-0 z-50 overflow-y-auto bg-slate-900/80 backdrop-blur-xs flex items-center justify-center p-3 sm:p-6 no-print">
          <div className="w-full max-w-2xl rounded-lg bg-white p-4 sm:p-6 shadow-2xl border border-slate-200">
            <div className="flex items-center justify-between pb-4 border-b border-slate-100">
              <div className="flex items-center gap-2.5">
                <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-blue-100 text-blue-700">
                  <Sparkles className="h-5 w-5" aria-hidden="true" />
                </div>
                <div>
                  <h3 className="text-base font-bold text-slate-900">
                    다중 페이지 회사 표준 NCR 양식 등록 & AI 복제
                  </h3>
                  <p className="text-xs text-slate-500">
                    여러 장의 양식 이미지(본문 + 사진대지) 또는 다중 페이지 PDF를 한 번에 업로드할 수 있습니다.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsClonerModalOpen(false)}
                className="rounded-md p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              >
                <X className="h-5 w-5" aria-hidden="true" />
              </button>
            </div>

            <div className="mt-5 space-y-4">
              <div>
                <label
                  htmlFor="template-name-input"
                  className="block text-xs font-semibold text-slate-700"
                >
                  양식 별칭 (회사명 또는 발주처명)
                </label>
                <input
                  id="template-name-input"
                  type="text"
                  value={newTemplateName}
                  onChange={(e) => setNewTemplateName(e.target.value)}
                  placeholder="예: 현대건설 2페이지 표준 양식, 삼성E&A NCR(사진대지 포함)"
                  className="mt-1.5 block w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
                />
              </div>

              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <span className="text-xs font-semibold text-slate-700">
                    회사 표준 NCR 빈 양식 파일 (다중 선택 가능)
                  </span>
                  {templateFiles.length > 0 && (
                    <span className="text-xs font-semibold text-blue-700">
                      총 {templateFiles.length}개 파일 선택됨
                    </span>
                  )}
                </div>

                <input
                  ref={templateFileInputRef}
                  type="file"
                  multiple
                  accept="image/*,application/pdf"
                  onChange={handleTemplateFilesChange}
                  className="sr-only"
                />

                {templateFiles.length === 0 ? (
                  <div
                    onClick={() => templateFileInputRef.current?.click()}
                    className="cursor-pointer flex flex-col items-center justify-center min-h-[160px] rounded-md border-2 border-dashed border-slate-300 bg-slate-50 p-6 transition-colors hover:border-blue-500 hover:bg-blue-50/30"
                  >
                    <UploadCloud className="h-9 w-9 text-slate-400" aria-hidden="true" />
                    <span className="mt-2 text-sm font-semibold text-slate-800">
                      클릭하여 양식 파일 첨부 (1장 또는 여러 장 동시 선택)
                    </span>
                    <span className="text-xs text-slate-500 mt-1">
                      PNG, JPG, WEBP 및 다중 페이지 PDF 지원
                    </span>
                  </div>
                ) : (
                  <div className="space-y-3">
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 max-h-56 overflow-y-auto p-2 bg-slate-50 border border-slate-200 rounded-md">
                      {templateFiles.map((item, idx) => (
                        <div
                          key={item.id}
                          className="relative flex flex-col items-center border border-slate-300 bg-white p-2 rounded shadow-xs"
                        >
                          <button
                            type="button"
                            onClick={() => handleRemoveTemplateFile(item.id)}
                            className="absolute -top-1.5 -right-1.5 rounded-full bg-rose-600 p-1 text-white hover:bg-rose-700"
                            title="삭제"
                          >
                            <X className="h-3 w-3" />
                          </button>

                          {item.isPdf ? (
                            <div className="flex flex-col items-center justify-center h-24 text-rose-600">
                              <FileText className="h-10 w-10" />
                              <span className="text-[10px] font-bold mt-1 text-slate-800 truncate max-w-[120px]">
                                {item.name}
                              </span>
                              <span className="text-[9px] text-slate-500">PDF 문서</span>
                            </div>
                          ) : (
                            <div className="flex flex-col items-center">
                              <img
                                src={item.previewUrl}
                                alt={`Page ${idx + 1}`}
                                className="h-24 w-full object-contain rounded"
                              />
                              <span className="text-[10px] font-medium text-slate-700 mt-1 truncate max-w-[120px]">
                                {idx + 1}p. {item.name}
                              </span>
                            </div>
                          )}
                        </div>
                      ))}
                    </div>

                    <div className="flex justify-end">
                      <button
                        type="button"
                        onClick={() => templateFileInputRef.current?.click()}
                        className="inline-flex items-center gap-1.5 rounded border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                      >
                        <Plus className="h-3.5 w-3.5" />
                        <span>파일 추가하기</span>
                      </button>
                    </div>
                  </div>
                )}
              </div>

              {cloneError && (
                <div className="flex items-start gap-2.5 rounded-md border border-rose-200 bg-rose-50 p-3 text-xs text-rose-800">
                  <AlertCircle className="h-4 w-4 text-rose-600 shrink-0 mt-0.5" />
                  <span>{cloneError}</span>
                </div>
              )}

              {/* 복제 완료 미리보기 */}
              {clonedHtmlResult && (
                <div className="space-y-2">
                  <div className="flex items-center justify-between text-xs text-emerald-800 bg-emerald-50 border border-emerald-200 p-2.5 rounded-md font-medium">
                    <span className="flex items-center gap-1.5">
                      <Check className="h-4 w-4 text-emerald-600" />
                      다중 페이지 양식 분석 및 A4 페이지 분할(`ncr-a4-page`), 사진 슬롯 매핑이 완료되었습니다!
                    </span>
                  </div>

                  <div className="max-h-60 overflow-y-auto rounded border border-slate-200 bg-slate-100 p-3 text-xs">
                    <div
                      dangerouslySetInnerHTML={{
                        __html: clonedHtmlResult
                          .replace(
                            /{{(PHOTO_[0-9]|PHOTO_URL|[A-Z_]+)}}/g,
                            (m) =>
                              `<mark style="background:#fef08a;padding:1px 3px;border-radius:2px;font-weight:bold;">${m}</mark>`,
                          ),
                      }}
                    />
                  </div>
                </div>
              )}
            </div>

            <div className="mt-6 flex items-center justify-end gap-3 pt-4 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setIsClonerModalOpen(false)}
                className="rounded-md border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
              >
                취소
              </button>

              {!clonedHtmlResult ? (
                <button
                  type="button"
                  onClick={handleCloneTemplate}
                  disabled={templateFiles.length === 0 || isCloning}
                  className="inline-flex items-center gap-2 rounded-md bg-blue-700 px-5 py-2 text-sm font-semibold text-white shadow-xs transition-colors hover:bg-blue-800 disabled:bg-slate-300 disabled:cursor-not-allowed"
                >
                  {isCloning ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" />
                      <span>다중 페이지 구조 정밀 분석 중 (약 20초)...</span>
                    </>
                  ) : (
                    <>
                      <Sparkles className="h-4 w-4" />
                      <span>AI 다중 페이지 양식 분석 및 변환</span>
                    </>
                  )}
                </button>
              ) : (
                <button
                  type="button"
                  onClick={handleSaveClonedTemplate}
                  className="inline-flex items-center gap-2 rounded-md bg-emerald-700 px-5 py-2 text-sm font-semibold text-white shadow-xs transition-colors hover:bg-emerald-800"
                >
                  <Check className="h-4 w-4" />
                  <span>이 템플릿 저장 및 적용</span>
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Stage 7: 프로젝트 시방서(Project Spec) 등록 / AI 분석 모달 */}
      {isSpecModalOpen && (
        <div className="fixed inset-0 z-50 overflow-y-auto bg-slate-900/80 backdrop-blur-xs flex items-center justify-center p-3 sm:p-6 no-print">
          <div className="w-full max-w-2xl rounded-lg bg-white p-4 sm:p-6 shadow-2xl border border-slate-200">
            <div className="flex items-center justify-between pb-4 border-b border-slate-100">
              <div className="flex items-center gap-2.5">
                <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-amber-100 text-amber-800 font-bold">
                  ★
                </div>
                <div>
                  <h3 className="text-base font-bold text-slate-900">
                    {isEditingExistingSpec
                      ? '프로젝트 시방서(Project Spec) 수정'
                      : '프로젝트 시방서(Project Spec) 등록 & AI 분석'}
                  </h3>
                  <p className="text-xs text-slate-500">
                    발주처 시방서 파일(PDF, 이미지, TXT) 또는 핵심 조항을 입력하면 AI가 VT 최우선 판정 기준을 자동 추출합니다.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsSpecModalOpen(false)}
                className="rounded-md p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              >
                <X className="h-5 w-5" aria-hidden="true" />
              </button>
            </div>

            <div className="mt-5 space-y-4 max-h-[70vh] overflow-y-auto pr-1">
              {/* 1. 시방서 파일 첨부 영역 */}
              <div className="rounded-lg border border-slate-200 bg-slate-50/50 p-4">
                <div className="flex items-center justify-between mb-2">
                  <label className="block text-xs font-bold text-slate-800">
                    1. 발주처 시방서 문서 첨부 (PDF, 이미지, TXT 다중 첨부 가능)
                  </label>
                  <input
                    ref={specFileInputRef}
                    type="file"
                    accept=".pdf,image/*,.txt"
                    multiple
                    onChange={handleSpecFilesChange}
                    className="sr-only"
                  />
                  <button
                    type="button"
                    onClick={() => specFileInputRef.current?.click()}
                    className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    <span>+ 파일 추가</span>
                  </button>
                </div>

                {specFiles.length > 0 ? (
                  <div className="space-y-1.5 mt-2">
                    {specFiles.map((sf) => (
                      <div
                        key={sf.id}
                        className="flex items-center justify-between rounded border border-slate-200 bg-white px-3 py-2 text-xs"
                      >
                        <div className="flex items-center gap-2 overflow-hidden">
                          <span
                            className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${
                              sf.isPdf
                                ? 'bg-rose-100 text-rose-800'
                                : sf.file.name.endsWith('.txt')
                                ? 'bg-amber-100 text-amber-800'
                                : 'bg-blue-100 text-blue-800'
                            }`}
                          >
                            {sf.isPdf ? 'PDF' : sf.file.name.endsWith('.txt') ? 'TXT' : 'IMAGE'}
                          </span>
                          <span className="truncate font-medium text-slate-800">{sf.name}</span>
                          <span className="text-[11px] text-slate-400 font-mono shrink-0">
                            ({formatFileSize(sf.size)})
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={() => handleRemoveSpecFile(sf.id)}
                          className="text-slate-400 hover:text-rose-600 p-1"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="text-[11px] text-slate-500 py-2 text-center">
                    첨부된 파일이 없습니다. 파일이 없다면 아래 텍스트 입력칸에 직접 조항을 붙여넣으셔도 됩니다.
                  </p>
                )}
              </div>

              {/* 2. 텍스트 직접 입력 / 메모 영역 */}
              <div>
                <label
                  htmlFor="spec-text-input"
                  className="block text-xs font-bold text-slate-800"
                >
                  2. 핵심 시방 조항 직접 입력 또는 붙여넣기 (선택 사항)
                </label>
                <textarea
                  id="spec-text-input"
                  rows={3}
                  value={specTextInput}
                  onChange={(e) => setSpecTextInput(e.target.value)}
                  placeholder="예: Doc No: PRJ-SP-P-001 / 스테인리스 용접부 산화변색(Heat Tint)은 AWS D18.2 Level 3 이하만 허용, 모든 언더컷 0.4mm 초과 금지, 스패터 및 아크 스트라이크 일체 불허..."
                  className="mt-1.5 block w-full rounded-md border border-slate-300 bg-white p-3 text-xs text-slate-900 placeholder:text-slate-400 focus:border-amber-500 focus:outline-none focus:ring-2 focus:ring-amber-500/20"
                />
              </div>

              {/* AI 분석 버튼 */}
              <div className="flex items-center justify-between gap-3 pt-1">
                <button
                  type="button"
                  onClick={handleAnalyzeProjectSpec}
                  disabled={isAnalyzingSpec || (specFiles.length === 0 && !specTextInput.trim())}
                  className="inline-flex w-full items-center justify-center gap-2 rounded-md bg-amber-500 px-4 py-2.5 text-xs font-bold text-white shadow-xs hover:bg-amber-600 disabled:bg-slate-200 disabled:text-slate-400 disabled:cursor-not-allowed transition-colors"
                >
                  {isAnalyzingSpec ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" />
                      <span>Gemini AI 시방서 기준 정밀 분석 및 추출 중...</span>
                    </>
                  ) : (
                    <>
                      <Sparkles className="h-4 w-4" />
                      <span>첨부 파일 / 텍스트에서 AI 핵심 VT 판정 기준 자동 추출</span>
                    </>
                  )}
                </button>
              </div>

              {specAnalysisError && (
                <div className="rounded-md border border-rose-200 bg-rose-50 p-3 text-xs text-rose-700">
                  {specAnalysisError}
                </div>
              )}

              {/* 3. 추출/편집된 시방서 정보 입력칸 */}
              <div className="rounded-lg border border-amber-200 bg-amber-50/30 p-4 space-y-3">
                <div className="text-xs font-bold text-amber-950 flex items-center gap-1.5">
                  <CheckCircle2 className="h-4 w-4 text-amber-600" />
                  <span>3. 최종 적용될 시방서 세부 정보 (직접 확인 및 수정 가능)</span>
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label
                      htmlFor="spec-doc-no"
                      className="block text-xs font-semibold text-slate-700"
                    >
                      시방서 문서 번호 (Doc No.)
                    </label>
                    <input
                      id="spec-doc-no"
                      type="text"
                      value={specDocNoInput}
                      onChange={(e) => setSpecDocNoInput(e.target.value)}
                      placeholder="예: PRJ-SP-P-001"
                      className="mt-1 block w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-xs font-mono font-bold text-slate-900 focus:border-amber-500 focus:outline-none focus:ring-2 focus:ring-amber-500/20"
                    />
                  </div>

                  <div>
                    <label
                      htmlFor="spec-name"
                      className="block text-xs font-semibold text-slate-700"
                    >
                      시방서 / 프로젝트 명칭
                    </label>
                    <input
                      id="spec-name"
                      type="text"
                      value={specNameInput}
                      onChange={(e) => setSpecNameInput(e.target.value)}
                      placeholder="예: 삼성전자 P4 플랜트 배관 용접 시방서"
                      className="mt-1 block w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-900 focus:border-amber-500 focus:outline-none focus:ring-2 focus:ring-amber-500/20"
                    />
                  </div>
                </div>

                <div>
                  <label
                    htmlFor="spec-reqs"
                    className="block text-xs font-semibold text-slate-700"
                  >
                    핵심 육안검사(VT) 합격/불합격 판정 기준 조항
                  </label>
                  <textarea
                    id="spec-reqs"
                    rows={5}
                    value={specRequirementsInput}
                    onChange={(e) => setSpecRequirementsInput(e.target.value)}
                    placeholder={`- 언더컷: 최대 깊이 0.4mm 이하만 허용 (초과 시 불합격 REJECT)\n- 열변색: AWS D18.2 Level 3 이하만 허용\n- 스패터: 배관 내외면 스패터 일체 잔류 금지`}
                    className="mt-1 block w-full rounded-md border border-slate-300 bg-white p-3 font-mono text-xs leading-relaxed text-slate-900 focus:border-amber-500 focus:outline-none focus:ring-2 focus:ring-amber-500/20"
                  />
                  <p className="mt-1 text-[11px] text-slate-500">
                    * 위 기준이 일반 규격보다 우선하여 AI 판독 시 1순위로 엄격하게 적용됩니다.
                  </p>
                </div>
              </div>
            </div>

            <div className="mt-6 flex items-center justify-end gap-3 pt-4 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setIsSpecModalOpen(false)}
                className="rounded-md border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                취소
              </button>

              <button
                type="button"
                onClick={handleSaveProjectSpec}
                className="inline-flex items-center gap-1.5 rounded-md bg-amber-600 px-5 py-2 text-xs font-bold text-white shadow-xs hover:bg-amber-700 transition-colors"
              >
                <Check className="h-4 w-4" />
                <span>시방서 저장 및 최우선 적용</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
