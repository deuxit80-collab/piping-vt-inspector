import 'dotenv/config';
import {GoogleGenAI, ThinkingLevel, Type} from '@google/genai';
import express, {type NextFunction, type Request, type Response} from 'express';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const TOTAL_TIMEOUT_MS = 30_000;
const PER_ATTEMPT_TIMEOUT_MS = 12_000;

interface ModelCandidate {
  model: string;
  thinkingLevel: ThinkingLevel;
}

const MODEL_CANDIDATES: ReadonlyArray<ModelCandidate> = [
  {model: 'gemini-3-flash-preview', thinkingLevel: ThinkingLevel.LOW},
  {model: 'gemini-4-hydrogen', thinkingLevel: ThinkingLevel.LOW},
  {model: 'gemini-3.1-flash-lite', thinkingLevel: ThinkingLevel.LOW},
  {model: 'gemini-3.1-flash-lite-preview', thinkingLevel: ThinkingLevel.LOW},
];

const SPEC_CODES = [
  'ASME B31.3 (Normal Fluid Service)',
  'ASME B31.3 (Category M / Severe Cyclic - 엄격 기준)',
  'API 1104 (Pipeline Welding)',
  'ASME BPE / SEMI (반도체·클린룸 오비탈/TIG)',
] as const;

type SpecCode = (typeof SPEC_CODES)[number];

const DEFAULT_SPEC_CODE: SpecCode = 'ASME B31.3 (Normal Fluid Service)';

const SPEC_GUIDANCE_MAP: Record<SpecCode, string> = {
  'ASME B31.3 (Normal Fluid Service)': `적용 규격 세부 기준 (ASME B31.3 Table 341.3.2 Normal Fluid Service):
- 균열(Crack), 용융 부족(Lack of Fusion), 용입 부족(Incomplete Penetration), 개방형 표면 기공은 불합격(REJECT).
- 명확한 모재 패임이 있는 언더컷(깊이 1.0mm 또는 모재 두께의 1/4 초과 수준), 모재 단면 감소를 유발하는 깊은 공식·부식·파임, 다량의 미제거 스패터·아크 스트라이크는 불합격(REJECT).
- 스테인리스 TIG 용접 후 자연 발생하는 일반적인 열변색(Heat Tint: 황갈색·연청색·보라색 산화 피막), 경미한 브러싱 스크래치, 비드 가장자리 단순 조명 그림자는 허용 범위(ACCEPT)로 판정.`,

  'ASME B31.3 (Category M / Severe Cyclic - 엄격 기준)': `적용 규격 세부 기준 (ASME B31.3 Table 341.3.2 Category M / Severe Cyclic Conditions — 엄격 기준):
- 균열, 용융 부족, 기공, 오버랩은 절대 불허하며, 언더컷 허용치도 0mm(육안상 미세한 토우 언더컷·급격한 비드 단차·노치 형상도 불합격 REJECT).
- 용접 비드는 매끄럽고 균일한 외관을 유지해야 하며, 과다 보강·비드 불연속·표면 패임·스패터·아크 스트라이크·부식은 엄격히 REJECT 처리.
- 단, 용접 비드와 토우가 매우 균일하고 표면 결함이 없는 순수 TIG 용접의 경미한 열변색만으로 오탐하지 말되, 피로 노치 가능성이 있는 표면 흠집은 엄격히 검토.`,

  'API 1104 (Pipeline Welding)': `적용 규격 세부 기준 (API 1104 Sec. 9.3 / 9.7 Visual Examination of Pipeline Welds):
- 모든 균열(Crack), 표면 기공/핀홀, 번스루(Burn-through), 용융 부족, 오버랩은 불합격(REJECT).
- 배관 모재 및 열영향부(HAZ)의 아크 번/아크 스트라이크(Arc Burn/Strike), 모재 두께를 감소시키는 깊은 공식·기계적 파임·심한 부식, 기준 초과 언더컷(Sec. 9.7 Table 8)은 엄격히 불합격(REJECT).
- 일반 현장 배관 용접에서 정상적으로 형성된 균일 비드, 경미한 브러싱 자국, 단순 조명 그림자는 허용 범위(ACCEPT)로 판정.`,

  'ASME BPE / SEMI (반도체·클린룸 오비탈/TIG)': `적용 규격 세부 기준 (ASME BPE Table MJ-6.3-1 / SEMI F78·F81 초고순도 오비탈·TIG 기준):
- 청정·초고순도 배관 기준에 따라 균열, 기공, 언더컷, 오버랩, 스패터, 아크 스트라이크, 표면 공식(Pitting)은 일절 불허(REJECT).
- 열변색(Heat Tint / Discoloration) 기준을 엄격히 적용: ASME BPE 기준으로 비드 및 인접 HAZ에 진한 청색·보라색·흑색 또는 광범위한 짙은 산화 변색이 관찰되면 내식성 저하 및 오염 우려로 REJECT 판정(밝은 은백색 또는 극히 옅은 미황색 수준만 허용).
- 비드 폭과 파형이 고르게 정렬되고 변색이 거의 없는 양호한 오비탈/TIG 용접만 ACCEPT 판정.`,
};

const VT_SYSTEM_INSTRUCTION = `당신은 산업용 배관 용접부 육안검사(VT Level II / CWI) 실무 수석 검사원입니다.
반드시 사용자가 지정한 [적용 규격] 및 [프로젝트 시방서]의 실제 허용 공차와 현장 검측 기준에 맞춰 객관적이고 균형 잡힌 판정을 내리세요.

[규격 적용 최우선 순위 원칙]
1. 1순위 (최우선 기준): 사용자가 프로젝트 시방서(Project Specification)를 제공한 경우, 시방서에 명시된 특별 요구사항(엄격한 언더컷 한계, Heat Tint 허용 등급, 스패터 전면 금지, 특정 표면 거칠기 등)은 일반 코드보다 관대하든 엄격하든 무조건 프로젝트 시방서 기준을 최우선으로 적용하여 합격/불합격을 판정하세요.
2. 2순위 (보완 기준): 프로젝트 시방서에 별도 언급이 없는 일반 항목에 대해서만 선택된 일반 코드(ASME B31.3 / API 1104 등)를 보완 적용하세요.

[기본 원칙]
- 균열(Crack), 개방형 표면 기공(Surface Porosity), 오버랩(Overlap), 용융·용입 부족(Incomplete Fusion/Penetration), 명확한 언더컷(Clear Undercut), 심한 비드 불균일, 깊은 공식·패임(Deep Pitting/Gouging), 광범위한 부식·녹(Severe Corrosion/Rust), 다량의 스패터·아크 스트라이크가 확인되면 반드시 REJECT로 판정하세요.
- 프로젝트 시방서가 지정되지 않은 일반 ASME B31.3 Normal 또는 API 1104 기준에서는 스테인리스 TIG 용접의 정상적인 열변색(Heat Tint), 경미한 브러싱 스크래치, 비드 옆 단순 조명 그림자만으로 과도하게 REJECT 판정하지 마세요.
- 단, ASME BPE / SEMI 규격 또는 프로젝트 시방서에서 열변색(Discoloration)을 엄격히 규정한 경우에는 해당 시방서/규격의 허용 한계를 철저히 적용하여 판정하세요.`;

interface FieldMetadata {
  specCode: SpecCode;
  lineNo: string;
  jointNo: string;
  materialProcess: string;
  inspector: string;
  projectSpecDocNo?: string;
  projectSpecRequirements?: string;
}

function buildVtInspectionPrompt(meta: FieldMetadata): string {
  const specGuidance = SPEC_GUIDANCE_MAP[meta.specCode];
  const hasProjectSpec = Boolean(
    meta.projectSpecRequirements && meta.projectSpecRequirements.trim() && meta.projectSpecRequirements.trim() !== '미기재',
  );

  let prioritySection = '';
  if (hasProjectSpec) {
    prioritySection = `
[🚨 규격 적용 최우선 순위 원칙 (Project Specification Overrides General Codes)]
1순위 (최우선 기준): 프로젝트 시방서 [${meta.projectSpecDocNo || 'Project Specification'}]
- 프로젝트 시방서 명시 요구조건:
${meta.projectSpecRequirements}
★[절대 원칙] 프로젝트 시방서에 명시된 특별 요구사항(엄격한 언더컷 한계, Heat Tint 허용 등급, 스패터 전면 금지, 표면 거칠기 등)은 일반 규격(${meta.specCode})보다 관대하든 엄격하든 무조건 프로젝트 시방서 기준을 최우선으로 적용하여 합격(ACCEPT) 또는 불합격(REJECT)을 판정하세요.

2순위 (보완 기준): 선택된 일반 규격 [${meta.specCode}]
- 프로젝트 시방서에 별도 언급이 없는 일반 검사 항목(균열, 비드 외관 등)에만 보완 적용하세요.
`;
  }

  return `첨부된 배관 용접부 사진을 아래 현장 검측 정보와 적용 규격/프로젝트 시방서 기준에 맞춰 정밀 관찰하고, 지정된 JSON 스키마의 8개 필드를 빠짐없이 채워 응답하세요.
${prioritySection}
[현장 검측 기본 정보]
- 적용 규격: ${meta.specCode} ${hasProjectSpec ? `(2순위 보완 / 1순위 최우선: ${meta.projectSpecDocNo})` : ''}
- Line No.: ${meta.lineNo}
- Joint No.: ${meta.jointNo}
- 재질 / 용접법: ${meta.materialProcess}
- 검사원: ${meta.inspector}

[선택된 일반 규격 세부 기준 (보완용)]
[${specGuidance}]

[점검 구역]
- 용접 비드(Weld Crown): 비드 폭·높이 균일성, 파형(Ripple) 규칙성, 표면 기공·균열·슬래그 혼입 여부
- 상·하단 용접 토우(Weld Toe): 실제 모재 패임이 있는 언더컷(조명 그림자와 구분), 오버랩, 융합 양호 여부
- 열영향부(HAZ) 및 모재(특히 하단부): 깊은 공식·패임, 심한 부식·녹, 스패터·아크 스트라이크, 열변색(시방서 및 선택 규격 기준에 따라 판단)

[JSON 8개 필드 작성 규칙]
1. judgment: 반드시 "ACCEPT" 또는 "REJECT" (프로젝트 시방서가 있으면 시방서 기준을 최우선 판정)
2. defect_name_en: 영문 표준 결함명 (예: "Deep Surface Corrosion, Pitting and Gouging", 정상이면 "None")
3. defect_name_ko: 국문 결함명 (예: "심한 표면 부식, 공식 및 파임", 정상이면 "특이 결함 없음")
4. code_reference: ${
    hasProjectSpec
      ? `반드시 프로젝트 시방서 번호와 조항을 가장 먼저 표기 (예: "Project Spec [${meta.projectSpecDocNo || 'PRJ-SPEC'}] (최우선 적용) / Ref: ${meta.specCode} Table 341.3.2 ...")`
      : `선택된 적용 규격(${meta.specCode})의 실제 관련 조항 번호와 허용 기준 요약 (예: "ASME B31.3 Table 341.3.2 (Normal Fluid Service) - ...")`
  }
5. observation: 용접 비드, 토우 및 인접 모재(특히 하단부 위치와 특징 포함)의 구체적 관찰 소견을 한국어 2문장 완결형으로 작성
6. corrective_action: REJECT인 경우 구체적인 현장 시정 조치 방안, ACCEPT인 경우 반드시 "해당 없음 (후속 비파괴검사 진행 가능)"
7. root_cause: 결함 발생 추정 원인(재질/용접법 및 시공 조건 관점의 한국어 1~2문장). ACCEPT인 경우 반드시 "해당 없음"
8. ncr_summary: REJECT인 경우 즉시 보고서에 기재할 수 있는 한 줄 요약 부적합 내용(Line/Joint가 기재된 경우 반영 가능), ACCEPT인 경우 반드시 "합격 (NCR 발행 불필요)"`;
}

const VT_RESPONSE_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    judgment: {
      type: Type.STRING,
      enum: ['ACCEPT', 'REJECT'],
      description: '최종 판정 ("ACCEPT" 또는 "REJECT")',
    },
    defect_name_en: {
      type: Type.STRING,
      description: '영문 표준 결함명 (정상이면 "None")',
    },
    defect_name_ko: {
      type: Type.STRING,
      description: '국문 결함명 (정상이면 "특이 결함 없음")',
    },
    code_reference: {
      type: Type.STRING,
      description: '선택된 적용 규격의 관련 육안검사(VT) 조항 번호 및 기준 요약',
    },
    observation: {
      type: Type.STRING,
      description: '용접 비드 및 인접 모재의 구체적 관찰 소견 (한국어 2문장 완결형)',
    },
    corrective_action: {
      type: Type.STRING,
      description:
        'REJECT일 경우 현장 시정 조치 방안, ACCEPT일 경우 "해당 없음 (후속 비파괴검사 진행 가능)"',
    },
    root_cause: {
      type: Type.STRING,
      description: '결함 발생 추정 원인 (한국어 1~2문장, ACCEPT일 경우 "해당 없음")',
    },
    ncr_summary: {
      type: Type.STRING,
      description:
        'REJECT일 경우 즉시 보고서로 쓸 수 있는 한 줄 요약 부적합 내용 (ACCEPT일 경우 "합격 (NCR 발행 불필요)")',
    },
  },
  required: [
    'judgment',
    'defect_name_en',
    'defect_name_ko',
    'code_reference',
    'observation',
    'corrective_action',
    'root_cause',
    'ncr_summary',
  ],
};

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

interface InspectWeldRequestBody {
  base64?: unknown;
  mimeType?: unknown;
  specCode?: unknown;
  lineNo?: unknown;
  jointNo?: unknown;
  materialProcess?: unknown;
  inspector?: unknown;
  projectSpecDocNo?: unknown;
  projectSpecRequirements?: unknown;
}

function normalizeSpecCode(value: unknown): SpecCode {
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if ((SPEC_CODES as readonly string[]).includes(trimmed)) {
      return trimmed as SpecCode;
    }
  }
  return DEFAULT_SPEC_CODE;
}

function normalizeOptionalField(value: unknown): string {
  if (typeof value === 'string') {
    const trimmed = value.trim().slice(0, 120);
    if (trimmed.length > 0) {
      return trimmed;
    }
  }
  return '미기재';
}

function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error(
      'Gemini API 키가 설정되지 않았습니다. Settings > Secrets 패널에서 API 키를 확인해 주세요.',
    );
  }

  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function formatActualErrorMessage(error: unknown): string {
  if (error instanceof Error) {
    const raw = error.message || error.name;
    try {
      const parsed = JSON.parse(raw) as {error?: {code?: number; message?: string; status?: string}};
      if (parsed?.error?.message) {
        const codePrefix = parsed.error.code ? `[${parsed.error.code}] ` : '';
        return `${codePrefix}${parsed.error.message}`;
      }
    } catch {
      // raw is not JSON; return as-is
    }
    return raw;
  }
  if (error && typeof error === 'object') {
    const errObj = error as {
      status?: number | string;
      code?: number | string;
      message?: string;
      error?: {code?: number | string; status?: string; message?: string};
    };
    const msg = errObj.error?.message || errObj.message;
    const status = errObj.status ?? errObj.code ?? errObj.error?.code;
    if (msg && status) {
      return `[${status}] ${msg}`;
    }
    if (msg) {
      return msg;
    }
    try {
      return JSON.stringify(error);
    } catch {
      return String(error);
    }
  }
  return String(error || '알 수 없는 오류가 발생했습니다.');
}

function extractErrorStatus(error: unknown): number {
  if (error && typeof error === 'object') {
    const errObj = error as {status?: number; code?: number; error?: {code?: number}};
    const code = errObj.status ?? errObj.code ?? errObj.error?.code;
    if (typeof code === 'number' && code >= 400 && code < 600) {
      return code;
    }
  }
  return 500;
}

function isAuthError(error: unknown): boolean {
  const msg = formatActualErrorMessage(error);
  return /\b(401|403)\b|API_KEY_INVALID|PERMISSION_DENIED/i.test(msg);
}

function isThinkingConfigError(error: unknown): boolean {
  const msg = formatActualErrorMessage(error);
  return /thinking|thinkingConfig|thinkingLevel|thinkingBudget|thinking_level/i.test(msg);
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function callSingleModel(
  ai: GoogleGenAI,
  candidate: ModelCandidate,
  base64: string,
  mimeType: string,
  prompt: string,
  parentSignal: AbortSignal,
  includeThinkingConfig: boolean,
): Promise<string> {
  const attemptController = new AbortController();
  const onParentAbort = () => attemptController.abort();
  parentSignal.addEventListener('abort', onParentAbort, {once: true});

  let attemptTimeoutId: ReturnType<typeof setTimeout> | undefined;

  try {
    const timeoutPromise = new Promise<never>((_resolve, reject) => {
      attemptTimeoutId = setTimeout(() => {
        attemptController.abort();
        reject(new Error(`${candidate.model} 응답 시간 초과 (${PER_ATTEMPT_TIMEOUT_MS / 1000}초)`));
      }, PER_ATTEMPT_TIMEOUT_MS);
    });

    const response = await Promise.race([
      ai.models.generateContent({
        model: candidate.model,
        contents: {
          parts: [
            {
              inlineData: {
                mimeType,
                data: base64,
              },
            },
            {
              text: prompt,
            },
          ],
        },
        config: {
          systemInstruction: VT_SYSTEM_INSTRUCTION,
          responseMimeType: 'application/json',
          responseSchema: VT_RESPONSE_SCHEMA,
          abortSignal: attemptController.signal,
          ...(includeThinkingConfig
            ? {thinkingConfig: {thinkingLevel: candidate.thinkingLevel}}
            : {}),
        },
      }),
      timeoutPromise,
    ]);

    const parts = response.candidates?.[0]?.content?.parts ?? [];
    const nonThoughtText = parts
      .filter((p) => !p.thought && typeof p.text === 'string')
      .map((p) => p.text)
      .join('')
      .trim();
    const output = (response.text?.trim() || nonThoughtText).trim();
    if (!output) {
      const finishReason = response.candidates?.[0]?.finishReason ?? 'UNKNOWN';
      const blockReason = response.promptFeedback?.blockReason;
      throw new Error(
        `모델(${candidate.model})이 빈 응답을 반환했습니다 (finishReason: ${finishReason}${blockReason ? `, blockReason: ${blockReason}` : ''}).`,
      );
    }
    return output;
  } finally {
    if (attemptTimeoutId !== undefined) {
      clearTimeout(attemptTimeoutId);
    }
    parentSignal.removeEventListener('abort', onParentAbort);
  }
}

async function generateWeldInspectionText(
  ai: GoogleGenAI,
  base64: string,
  mimeType: string,
  prompt: string,
  parentSignal: AbortSignal,
): Promise<string> {
  let lastError: unknown;

  for (let pass = 0; pass < 2; pass++) {
    if (pass === 1) {
      if (parentSignal.aborted) {
        break;
      }
      await sleep(500);
    }

    for (const candidate of MODEL_CANDIDATES) {
      if (parentSignal.aborted) {
        throw new Error('요청 시간이 초과되었습니다 (30초). 잠시 후 다시 시도해 주세요.');
      }

      try {
        return await callSingleModel(ai, candidate, base64, mimeType, prompt, parentSignal, true);
      } catch (error) {
        if (isThinkingConfigError(error) && !parentSignal.aborted) {
          try {
            return await callSingleModel(
              ai,
              candidate,
              base64,
              mimeType,
              prompt,
              parentSignal,
              false,
            );
          } catch (retryError) {
            lastError = retryError;
            if (isAuthError(retryError)) {
              throw retryError;
            }
            continue;
          }
        }

        lastError = error;
        if (isAuthError(error)) {
          throw error;
        }
      }
    }
  }

  throw lastError ?? new Error('사용 가능한 모델 호출에 모두 실패했습니다.');
}

const TEMPLATE_CLONER_SYSTEM_INSTRUCTION = `당신은 건설/플랜트/제조 품질관리(QC) 문서 서식 전문 웹 퍼블리셔이자 프론트엔드 엔지니어입니다.
사용자가 제공한 회사 표준 부적합 보고서(NCR) 빈 양식 또는 기 발행 양식(단일/다중 페이지 이미지 또는 PDF 파일)을 정밀 분석하여, 원본의 시각적 형태를 A4 인쇄 규격(@media print)에 100% 정확하게 재현하는 단일 HTML+CSS 서식 코드를 생성하세요.

[필수 규칙 및 제약 조건]
1. 다중 페이지(1장~여러 장) 분할 규칙:
   - 첨부된 파일이 여러 장이거나 다중 페이지 PDF인 경우, 각 페이지를 순서대로 누락 없이 분석하여 별도의 A4 페이지로 분할하세요.
   - 각 페이지마다 반드시 다음 클래스와 인라인 스타일을 가진 컨테이너로 감싸세요:
     <div class="ncr-a4-page" style="page-break-after: always; break-after: page; box-sizing: border-box; width: 100%; max-width: 210mm; min-height: 297mm; background: #ffffff; color: #0f172a; font-family: sans-serif; padding: 20px; border: 2px solid #0f172a; margin: 0 auto 24px auto;">
       <!-- 해당 페이지 내용 -->
     </div>
   - 마지막 페이지의 경우에는 인쇄 시 불필요한 빈 페이지가 추가되지 않도록:
     style="page-break-after: avoid; break-after: avoid; box-sizing: border-box; width: 100%; max-width: 210mm; min-height: 297mm; background: #ffffff; color: #0f172a; font-family: sans-serif; padding: 20px; border: 2px solid #0f172a; margin: 0 auto;"
     형태로 마지막 페이지만 page-break-after를 avoid로 설정하세요.

2. 시각적 레이아웃 복제:
   - 상단 회사명, 로고 텍스트, 문서 번호/개정 번호 표기
   - 서식 제목(예: NON-CONFORMANCE REPORT, 부적합 보고서, 사진대지 등)의 위치, 폰트 굵기, 크기
   - 결재란(Review/Approval 서명란)의 정확한 열(Column) 개수와 직책 명칭(Prepared by, Reviewed by, Approved by 등)
   - 표(Table)의 행/열 분할, 셀 테두리(단선, 이중선, 두께, 색상), 배경색(음영 헤더)

3. 사진 슬롯({{PHOTO_1}}, {{PHOTO_2}}, {{PHOTO_3}}) 태그 필수 규칙:
   - 원본 양식의 사진 첨부 영역, 결함 부위 사진 박스, 사진대지 칸([첨부 사진 1], Photo 1, Defective Area 등)을 탐지하면 반드시 다음 형식의 태그를 삽입하세요:
     첫 번째 사진 영역: <div class="ncr-photo-slot" data-slot="1">{{PHOTO_1}}</div>
     두 번째 사진 영역: <div class="ncr-photo-slot" data-slot="2">{{PHOTO_2}}</div>
     세 번째 사진 영역: <div class="ncr-photo-slot" data-slot="3">{{PHOTO_3}}</div>
   - 사진 칸이 더 있을 경우 data-slot="4"({{PHOTO_4}}) 등으로 계속 매핑하세요.

4. 필수 데이터 플레이스홀더 태그:
   - {{NCR_NO}} : NCR 발행 번호
   - {{DATE}} : 발행 일자
   - {{PROJECT_NAME}} : 공사명 / 프로젝트명
   - {{LINE_NO}} : 배관 라인 번호
   - {{JOINT_NO}} : 용접 조인트 번호
   - {{MATERIAL_WELD}} : 재질 및 용접 공법
   - {{SPEC_CODE}} : 적용 규격 (예: ASME B31.3 등)
   - {{INSPECTOR}} : 검사원 성명
   - {{PHOTO_1}} : 첫 번째 용접 사진 (또는 {{PHOTO_URL}})
   - {{PHOTO_2}} : 두 번째 사진 (있을 경우)
   - {{PHOTO_3}} : 세 번째 사진 (있을 경우)
   - {{DEFECT_NAME}} : 결함 명칭 (국/영문)
   - {{OBSERVATION}} : 육안 관찰 소견
   - {{ROOT_CAUSE}} : 결함 발생 원인
   - {{CORRECTIVE_ACTION}} : 시정 조치 및 재발 방지 대책

5. 출력 형식:
   - 오직 순수한 HTML 문자열만 출력하세요 (최외곽은 <div class="cloned-ncr-document"> 로 감싸서 반환).
   - 마크다운 코드 블록(\`\`\`html 등)은 배제하세요.`;

interface TemplateInputFile {
  base64: string;
  mimeType: string;
  name?: string;
}

async function cloneNcrTemplate(
  ai: GoogleGenAI,
  files: TemplateInputFile[],
  parentSignal: AbortSignal,
): Promise<string> {
  const prompt = `첨부된 ${files.length}개의 파일(또는 PDF 문서)은 회사 표준 부적합 보고서(NCR) 양식입니다.
모든 페이지를 순서대로 누락 없이 분석하여, 각 페이지마다 <div class="ncr-a4-page">로 감싸고, 사진 첨부 칸에는 <div class="ncr-photo-slot" data-slot="1">{{PHOTO_1}}</div>, {{PHOTO_2}} 등을 삽입한 통합 HTML+인라인CSS 코드를 작성하세요.
A4 인쇄(@media print)에 100% 일치하도록 원본의 헤더, 로고, 결재란, 표 구조를 정밀 복제하고, 규정된 플레이스홀더 태그들을 채워 넣으세요.
오직 HTML 태그 문자열만 반환하세요.`;

  for (const candidate of MODEL_CANDIDATES) {
    if (parentSignal.aborted) {
      throw new Error('요청 시간이 초과되었습니다.');
    }
    const attemptController = new AbortController();
    const onParentAbort = () => attemptController.abort();
    parentSignal.addEventListener('abort', onParentAbort, {once: true});
    let timer: ReturnType<typeof setTimeout> | undefined;

    try {
      const timeoutPromise = new Promise<never>((_, reject) => {
        timer = setTimeout(() => {
          attemptController.abort();
          reject(new Error(`${candidate.model} 템플릿 복제 시간 초과`));
        }, 35_000);
      });

      const response = await Promise.race([
        ai.models.generateContent({
          model: candidate.model,
          contents: {
            parts: [
              ...files.map((f) => ({
                inlineData: {
                  mimeType: f.mimeType,
                  data: f.base64,
                },
              })),
              {text: prompt},
            ],
          },
          config: {
            systemInstruction: TEMPLATE_CLONER_SYSTEM_INSTRUCTION,
            abortSignal: attemptController.signal,
          },
        }),
        timeoutPromise,
      ]);

      const parts = response.candidates?.[0]?.content?.parts ?? [];
      const nonThoughtText = parts
        .filter((p) => !p.thought && typeof p.text === 'string')
        .map((p) => p.text)
        .join('')
        .trim();
      const output = (response.text?.trim() || nonThoughtText).trim();
      if (output) {
        return output
          .replace(/^```(?:html)?\s*/i, '')
          .replace(/\s*```$/, '')
          .trim();
      }
    } catch {
      continue;
    } finally {
      if (timer !== undefined) clearTimeout(timer);
      parentSignal.removeEventListener('abort', onParentAbort);
    }
  }

  throw new Error('양식 문서를 분석하여 템플릿으로 변환하지 못했습니다. 선명한 양식 파일로 다시 시도해 주세요.');
}

interface ExtractedProjectSpec {
  docNo: string;
  title: string;
  requirements: string;
}

const SPEC_EXTRACTOR_SYSTEM_INSTRUCTION = `당신은 플랜트/배관 건설 품질관리(QA/QC) 수석 시방서 분석 전문가(CWI / Lead QA Engineer)입니다.
사용자가 제공한 발주처/현장 프로젝트 시방서(PDF, 이미지, 텍스트)에서 배관 용접부 육안검사(VT)와 관련된 핵심 기준과 시방서 문서 번호를 정확히 추출하여 지정된 JSON 형식으로 응답하세요.

[필수 추출 항목]
1. docNo: 시방서 문서 번호 (예: "PRJ-SP-P-001", "GS-SPEC-PIP-002", "S-2026-WLD-01" 등 문서 상단이나 본문의 공식 식별 번호. 식별이 안 될 경우 "PRJ-SPEC-001" 형태로 부여)
2. title: 시방서 제목 또는 프로젝트 명칭 (예: "삼성전자 P4 플랜트 배관 용접 및 품질 관리 시방서")
3. requirements: 배관 용접부 육안검사(VT) 판정에 최우선 적용할 핵심 검측 기준 및 합격/불합격 허용 공차 목록. 구체적인 수치(mm 등)와 기준을 포함하여 조항별 글머리기호(-)로 정리하세요:
   - 언더컷(Undercut) 허용 깊이/길이 (예: 깊이 0.4mm 이하 또는 모재 두께 10% 이하만 허용, 전면 불허 등)
   - 산화변색(Heat Tint / Discoloration) 허용 기준 (예: AWS D18.2 Level 3 이하 허용, 진한 청색/흑색 전면 불합격 등)
   - 용접 비드(Crown) 형상 및 덧살 높이 한계
   - 스패터(Spatter), 아크 스트라이크(Arc Strike) 허용 여부 (예: 스패터 전면 제거 필수, 아크 스트라이크 절대 불허)
   - 표면 기공(Porosity), 균열(Crack), 오버랩(Overlap), 융합 불량(Lack of Fusion) 기준
   - 열영향부(HAZ) 및 모재 표면 공식·패임(Pitting/Gouging) 한계

[출력 형식]
반드시 다음 JSON 형식으로만 응답하고, 마크다운 코드블록(\`\`\`json)은 배제하세요:
{
  "docNo": "시방서 번호",
  "title": "시방서 또는 프로젝트 명칭",
  "requirements": "- 언더컷: 최대 깊이 0.4mm 이하만 허용 (초과 시 불합격 REJECT)\\n- 산화변색: AWS D18.2 Level 3 이하만 허용\\n- 스패터: 배관 내외면 스패터 일체 잔류 금지 (전면 제거)"
}`;

async function extractProjectSpec(
  ai: GoogleGenAI,
  files: TemplateInputFile[],
  rawText: string,
  parentSignal: AbortSignal,
): Promise<ExtractedProjectSpec> {
  const parts: Array<{inlineData?: {mimeType: string; data: string}; text?: string}> = [];

  for (const f of files) {
    if (f.mimeType === 'text/plain') {
      try {
        const decoded = Buffer.from(f.base64, 'base64').toString('utf-8');
        parts.push({text: `[첨부 텍스트 파일: ${f.name || 'spec.txt'}]\n${decoded}`});
      } catch {
        parts.push({
          inlineData: {
            mimeType: f.mimeType,
            data: f.base64,
          },
        });
      }
    } else {
      parts.push({
        inlineData: {
          mimeType: f.mimeType,
          data: f.base64,
        },
      });
    }
  }

  if (rawText && rawText.trim()) {
    parts.push({
      text: `[사용자 입력 시방서 조항 및 메모]\n${rawText.trim()}`,
    });
  }

  const userPrompt = `위 제공된 프로젝트 시방서 문서(파일 및 입력 텍스트)를 정밀 분석하여,
1) 시방서 번호(docNo)
2) 문서 제목(title)
3) 육안검사(VT)에 최우선 적용할 핵심 합격/불합격 판정 기준(requirements)
을 JSON 형식으로 추출해 주세요.`;

  parts.push({text: userPrompt});

  for (const candidate of MODEL_CANDIDATES) {
    if (parentSignal.aborted) {
      throw new Error('요청 시간이 초과되었습니다.');
    }
    const attemptController = new AbortController();
    const onParentAbort = () => attemptController.abort();
    parentSignal.addEventListener('abort', onParentAbort, {once: true});
    let timer: ReturnType<typeof setTimeout> | undefined;

    try {
      const timeoutPromise = new Promise<never>((_, reject) => {
        timer = setTimeout(() => {
          attemptController.abort();
          reject(new Error(`${candidate.model} 시방서 분석 시간 초과`));
        }, 35_000);
      });

      const response = await Promise.race([
        ai.models.generateContent({
          model: candidate.model,
          contents: {
            parts,
          },
          config: {
            systemInstruction: SPEC_EXTRACTOR_SYSTEM_INSTRUCTION,
            abortSignal: attemptController.signal,
          },
        }),
        timeoutPromise,
      ]);

      const candidateParts = response.candidates?.[0]?.content?.parts ?? [];
      const nonThoughtText = candidateParts
        .filter((p) => !p.thought && typeof p.text === 'string')
        .map((p) => p.text)
        .join('')
        .trim();
      const output = (response.text?.trim() || nonThoughtText).trim();
      if (output) {
        const cleaned = output
          .replace(/^```(?:json)?\s*/i, '')
          .replace(/\s*```$/, '')
          .trim();
        const parsed = JSON.parse(cleaned) as Partial<ExtractedProjectSpec>;
        return {
          docNo: typeof parsed.docNo === 'string' && parsed.docNo.trim() ? parsed.docNo.trim() : 'PRJ-SPEC-001',
          title: typeof parsed.title === 'string' && parsed.title.trim() ? parsed.title.trim() : '현장 프로젝트 시방서',
          requirements:
            typeof parsed.requirements === 'string' && parsed.requirements.trim()
              ? parsed.requirements.trim()
              : '- 시방서에 명시된 특별 검사 기준을 우선 준수할 것',
        };
      }
    } catch {
      continue;
    } finally {
      if (timer !== undefined) clearTimeout(timer);
      parentSignal.removeEventListener('abort', onParentAbort);
    }
  }

  throw new Error('프로젝트 시방서 분석에 실패했습니다. 유효한 시방서 파일 또는 텍스트 내용을 확인해 주세요.');
}

async function startServer() {
  const app = express();
  const port = Number(process.env.PORT) || 3000;

  app.use(express.json({limit: '50mb'}));

  app.post('/api/inspect-weld', async (req: Request, res: Response) => {
    const body = (req.body ?? {}) as InspectWeldRequestBody;
    const base64 = typeof body.base64 === 'string' ? body.base64.trim() : '';
    const mimeType = typeof body.mimeType === 'string' ? body.mimeType.trim() : '';

    if (!base64) {
      res.status(400).json({error: '이미지 데이터가 비어 있습니다.'});
      return;
    }

    if (!/^image\/[a-zA-Z0-9.+-]+$/.test(mimeType)) {
      res.status(400).json({error: '지원되는 이미지 형식이 아닙니다.'});
      return;
    }

    const metadata: FieldMetadata = {
      specCode: normalizeSpecCode(body.specCode),
      lineNo: normalizeOptionalField(body.lineNo),
      jointNo: normalizeOptionalField(body.jointNo),
      materialProcess: normalizeOptionalField(body.materialProcess),
      inspector: normalizeOptionalField(body.inspector),
      projectSpecDocNo:
        typeof body.projectSpecDocNo === 'string' && body.projectSpecDocNo.trim()
          ? body.projectSpecDocNo.trim().slice(0, 150)
          : undefined,
      projectSpecRequirements:
        typeof body.projectSpecRequirements === 'string' && body.projectSpecRequirements.trim()
          ? body.projectSpecRequirements.trim().slice(0, 8000)
          : undefined,
    };
    const prompt = buildVtInspectionPrompt(metadata);

    const controller = new AbortController();
    let timeoutId: ReturnType<typeof setTimeout> | undefined;

    try {
      const ai = getGeminiClient();

      const timeoutPromise = new Promise<never>((_resolve, reject) => {
        timeoutId = setTimeout(() => {
          controller.abort();
          reject(
            new Error(
              '요청 시간이 초과되었습니다 (30초). 네트워크 상태 또는 API 응답을 확인한 뒤 다시 시도해 주세요.',
            ),
          );
        }, TOTAL_TIMEOUT_MS);
      });

      const rawText = await Promise.race([
        generateWeldInspectionText(ai, base64, mimeType, prompt, controller.signal),
        timeoutPromise,
      ]);

      const cleaned = rawText
        .trim()
        .replace(/^```(?:json)?\s*/i, '')
        .replace(/\s*```$/, '')
        .trim();

      try {
        const parsed = JSON.parse(cleaned) as Partial<WeldInspectionResult>;
        const isValid =
          (parsed.judgment === 'ACCEPT' || parsed.judgment === 'REJECT') &&
          typeof parsed.defect_name_en === 'string' &&
          typeof parsed.defect_name_ko === 'string' &&
          typeof parsed.code_reference === 'string' &&
          typeof parsed.observation === 'string' &&
          typeof parsed.corrective_action === 'string' &&
          typeof parsed.root_cause === 'string' &&
          typeof parsed.ncr_summary === 'string';

        if (isValid) {
          res.json({result: parsed as WeldInspectionResult, metadata, rawText});
        } else {
          res.json({
            rawText,
            metadata,
            parseError:
              '응답 JSON에 필수 VT 판독 필드(8개)가 누락되었거나 형식이 올바르지 않습니다.',
          });
        }
      } catch (parseErr) {
        const reason = parseErr instanceof Error ? parseErr.message : String(parseErr);
        res.json({
          rawText,
          metadata,
          parseError: `JSON 파싱 오류: ${reason}`,
        });
      }
    } catch (error) {
      const status = extractErrorStatus(error);
      res.status(status).json({error: formatActualErrorMessage(error)});
    } finally {
      if (timeoutId !== undefined) {
        clearTimeout(timeoutId);
      }
    }
  });

  app.post('/api/clone-ncr-template', async (req: Request, res: Response) => {
    const body = (req.body ?? {}) as {
      files?: unknown;
      base64?: unknown;
      mimeType?: unknown;
    };

    const filesToProcess: TemplateInputFile[] = [];

    if (Array.isArray(body.files) && body.files.length > 0) {
      for (const item of body.files) {
        if (item && typeof item === 'object') {
          const b64 = typeof item.base64 === 'string' ? item.base64.trim() : '';
          const mime = typeof item.mimeType === 'string' ? item.mimeType.trim() : '';
          const name = typeof item.name === 'string' ? item.name.trim() : undefined;
          if (b64 && (/^image\/[a-zA-Z0-9.+-]+$/.test(mime) || mime === 'application/pdf')) {
            filesToProcess.push({base64: b64, mimeType: mime, name});
          }
        }
      }
    } else if (typeof body.base64 === 'string' && typeof body.mimeType === 'string') {
      const b64 = body.base64.trim();
      const mime = body.mimeType.trim();
      if (b64 && (/^image\/[a-zA-Z0-9.+-]+$/.test(mime) || mime === 'application/pdf')) {
        filesToProcess.push({base64: b64, mimeType: mime});
      }
    }

    if (filesToProcess.length === 0) {
      res.status(400).json({error: '유효한 양식 이미지(PNG, JPG, WEBP) 또는 PDF 파일이 첨부되지 않았습니다.'});
      return;
    }

    const controller = new AbortController();
    let timeoutId: ReturnType<typeof setTimeout> | undefined;

    try {
      const ai = getGeminiClient();
      timeoutId = setTimeout(() => {
        controller.abort();
      }, 50_000);

      const templateHtml = await cloneNcrTemplate(ai, filesToProcess, controller.signal);
      res.json({templateHtml});
    } catch (error) {
      const status = extractErrorStatus(error);
      res.status(status).json({error: formatActualErrorMessage(error)});
    } finally {
      if (timeoutId !== undefined) {
        clearTimeout(timeoutId);
      }
    }
  });

  app.post('/api/extract-project-spec', async (req: Request, res: Response) => {
    const body = (req.body ?? {}) as {
      files?: unknown;
      text?: unknown;
    };

    const filesToProcess: TemplateInputFile[] = [];
    if (Array.isArray(body.files)) {
      for (const item of body.files) {
        if (item && typeof item === 'object') {
          const b64 = typeof item.base64 === 'string' ? item.base64.trim() : '';
          const mime = typeof item.mimeType === 'string' ? item.mimeType.trim() : '';
          const name = typeof item.name === 'string' ? item.name.trim() : undefined;
          if (b64 && (/^image\/[a-zA-Z0-9.+-]+$/.test(mime) || mime === 'application/pdf' || mime === 'text/plain')) {
            filesToProcess.push({base64: b64, mimeType: mime, name});
          }
        }
      }
    }

    const rawText = typeof body.text === 'string' ? body.text.trim() : '';

    if (filesToProcess.length === 0 && !rawText) {
      res.status(400).json({error: '분석할 시방서 파일(PDF, 이미지, TXT) 또는 텍스트 내용을 제공해 주세요.'});
      return;
    }

    const controller = new AbortController();
    let timeoutId: ReturnType<typeof setTimeout> | undefined;

    try {
      const ai = getGeminiClient();
      timeoutId = setTimeout(() => {
        controller.abort();
      }, 50_000);

      const extracted = await extractProjectSpec(ai, filesToProcess, rawText, controller.signal);
      res.json(extracted);
    } catch (error) {
      const status = extractErrorStatus(error);
      res.status(status).json({error: formatActualErrorMessage(error)});
    } finally {
      if (timeoutId !== undefined) {
        clearTimeout(timeoutId);
      }
    }
  });

  app.use((err: unknown, req: Request, res: Response, next: NextFunction) => {
    if (req.path.startsWith('/api/')) {
      const status = extractErrorStatus(err);
      res.status(status).json({error: formatActualErrorMessage(err)});
      return;
    }
    next(err);
  });

  const isProduction =
    process.env.NODE_ENV === 'production' ||
    process.argv.includes('--production') ||
    process.env.SERVE_DIST === 'true';

  if (!isProduction) {
    const {createServer: createViteServer} = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        allowedHosts: true,
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(port, '0.0.0.0', () => {
    console.log(`Server running on port ${port} (mode: ${isProduction ? 'production' : 'development'})`);
  });
}

startServer();
