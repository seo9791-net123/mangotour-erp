import { GoogleGenAI, Type } from '@google/genai';

export const config = {
  api: {
    bodyParser: {
      sizeLimit: '15mb',
    },
  },
};

interface ApiRequest {
  method?: string;
  body?: unknown;
}

interface ApiResponse {
  status: (code: number) => ApiResponse;
  json: (data: unknown) => void;
}

export default async function handler(req: ApiRequest, res: ApiResponse) {
  if (req.method !== 'POST') {
    res.status(405).json({ error: 'Method Not Allowed' });
    return;
  }

  try {
    const rawBody = typeof req.body === 'string' ? JSON.parse(req.body) : req.body;
    const { image, mimeType, data } = (rawBody || {}) as {
      image?: { mimeType?: string; data: string };
      mimeType?: string;
      data?: string;
    };

    const rawData = image?.data || data || '';
    const resolvedMimeType = image?.mimeType || mimeType || 'image/jpeg';

    if (!rawData) {
      res.status(400).json({ error: '분석할 명함 이미지가 전달되지 않았습니다.' });
      return;
    }

    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
      res.status(503).json({
        error: '서버에 GEMINI_API_KEY가 설정되어 있지 않습니다. 배포 환경변수(GEMINI_API_KEY)를 확인해 주세요.',
      });
      return;
    }

    const ai = new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });

    const cleanBase64 = rawData.includes(',') ? rawData.split(',')[1] : rawData;

    const systemInstruction = `당신은 베트남 여행사 '망고투어(MANGO TOUR)'의 다국어(한국어·영어·베트남어) 명함 OCR 및 협력사 정보 추출 AI입니다.
첨부된 명함 사진(또는 캡처 이미지)을 판독하여 아래 JSON 구조로 정확히 추출하세요. 명함 사진이 90도/180도 회전되었거나 기울어져 있더라도 방향을 보정해 판독하세요.

[추출 규칙]
1. companyName: 회사명, 골프장명, 호텔명, 리조트명, 식당명, 차량업체명 등 협력사 이름. (로고·상단에 표기된 정식 명칭)
2. category: 명함의 업종/내용을 분석해 반드시 다음 5개 중 가장 적합한 1개를 선택하세요:
   - "호텔" (호텔, 리조트, 풀빌라, 레지던스, 숙박)
   - "차량" (전용차량, 리무진, 렌터카, 버스, 운수)
   - "가이드" (투어 가이드, 인솔자, 프리랜서 가이드)
   - "골프장" (골프장, CC, Golf Club, Golf & Country Club)
   - "식당/기타" (식당, 레스토랑, 마사지/스파, 옵션 투어, 기타 업체)
3. region: 명함 주소나 지역명을 보고 해당 지역이 명확하면 다음 중 하나로 반환 (불명확하면 "미지정"):
   "호치민" | "붕따우" | "무이네" | "나트랑" | "달랏" | "미지정"
   (참고: Ho Chi Minh, Saigon, HCMC, Binh Duong, Dong Nai, Long Thanh -> "호치민")
4. contactPerson: 담당자 성함 (한국어/영어/베트남어 이름). 없으면 "".
5. position: 직책/직급 (예: Sales Manager, 부장, 팀장, Director 등). 없으면 "".
6. phone: 대표/휴대폰 전화번호 (+84..., 090..., 028... 등). 휴대폰 번호가 여러 개면 개인 휴대폰(09x / 03x / 07x / 08x / +84 9x 등)을 우선 선택하고, 유선 대표번호만 있으면 유선번호를 넣으세요.
7. zalo: 명함에 Zalo 번호, Zalo 로고/아이콘 옆 번호 또는 ID가 적혀 있으면 추출하세요. 별도 Zalo 표기가 없으면 추출한 휴대폰 번호(phone)와 동일하게 입력하고, phone도 비어 있으면 ""로 두세요.
8. kakao: 명함에 KakaoTalk ID, 카톡 ID, 카카오톡 표기가 적혀 있으면 추출하세요. 없으면 "".
9. memo: 이메일 주소, 회사 상세 주소, 웹사이트 URL, 팩스 번호, 추가 유선번호, 부서명, 계좌번호 등 수배·연락에 유용한 나머지 정보를 깔끔하게 항목별로 줄바꿈 정리하세요 (예: "이메일: ...\\n주소: ...\\n웹사이트: ...").`;

    const response = await ai.models.generateContent({
      model: 'gemini-4-hydrogen',
      contents: {
        parts: [
          {
            inlineData: {
              mimeType: resolvedMimeType,
              data: cleanBase64,
            },
          },
          {
            text: '이 명함 이미지에서 협력사명, 추천 카테고리, 지역, 담당자 성함, 직책, 전화번호, Zalo, 카카오톡 ID, 기타 유용한 메모(이메일/주소/웹사이트 등)를 JSON 스키마에 맞춰 추출해 주세요.',
          },
        ],
      },
      config: {
        systemInstruction,
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            companyName: { type: Type.STRING },
            category: {
              type: Type.STRING,
              enum: ['호텔', '차량', '가이드', '골프장', '식당/기타'],
            },
            region: {
              type: Type.STRING,
              enum: ['호치민', '붕따우', '무이네', '나트랑', '달랏', '미지정'],
            },
            contactPerson: { type: Type.STRING },
            position: { type: Type.STRING },
            phone: { type: Type.STRING },
            zalo: { type: Type.STRING },
            kakao: { type: Type.STRING },
            memo: { type: Type.STRING },
          },
          required: [
            'companyName',
            'category',
            'region',
            'contactPerson',
            'position',
            'phone',
            'zalo',
            'kakao',
            'memo',
          ],
        },
      },
    });

    const rawText = response.text?.trim();
    if (!rawText) {
      res.status(502).json({
        error: 'AI 응답이 비어 있습니다. 명함 사진의 선명도를 확인한 후 다시 시도해 주세요.',
      });
      return;
    }

    const parsed = JSON.parse(rawText) as {
      companyName?: string;
      category?: string;
      region?: string;
      contactPerson?: string;
      position?: string;
      phone?: string;
      zalo?: string;
      kakao?: string;
      memo?: string;
    };

    const rawRegion = String(parsed.region || '').trim();
    const normalizedRegion = rawRegion === '미지정' ? '' : rawRegion;
    const normalizedPhone = String(parsed.phone || '').trim();
    const normalizedZalo = String(parsed.zalo || '').trim() || normalizedPhone;

    res.status(200).json({
      data: {
        companyName: String(parsed.companyName || '').trim(),
        category: String(parsed.category || '식당/기타').trim(),
        region: normalizedRegion,
        contactPerson: String(parsed.contactPerson || '').trim(),
        position: String(parsed.position || '').trim(),
        phone: normalizedPhone,
        zalo: normalizedZalo,
        kakao: String(parsed.kakao || '').trim(),
        memo: String(parsed.memo || '').trim(),
      },
    });
  } catch (err: unknown) {
    console.error('[api/parse-business-card error]', err);
    const message = err instanceof Error ? err.message : '알 수 없는 오류가 발생했습니다.';
    if (message.includes('API_KEY_INVALID') || message.includes('PERMISSION_DENIED')) {
      res.status(403).json({
        error: 'Gemini API 키가 유효하지 않거나 권한이 없습니다. 환경변수(GEMINI_API_KEY)를 확인해 주세요.',
      });
      return;
    }
    if (message.includes('RESOURCE_EXHAUSTED') || message.includes('429')) {
      res.status(429).json({
        error: 'Gemini API 요청 한도를 초과했습니다. 잠시 후 다시 시도해 주세요.',
      });
      return;
    }
    if (message.includes('UNAVAILABLE') || message.includes('503') || message.includes('high demand')) {
      res.status(503).json({
        error: 'AI 분석 서버가 일시적으로 혼잡합니다. 잠시 후 다시 시도해 주세요.',
      });
      return;
    }
    res.status(500).json({ error: `명함 분석 중 오류가 발생했습니다: ${message}` });
  }
}
