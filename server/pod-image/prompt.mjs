/**
 * 提示词模板拼装与上游瞬时错误判定工具
 *
 * 反推已统一走外部 VLM API（server/cutout-ask-vlm.mjs），本模块只保留通用模板工具与
 * 上游瞬时错误分类（UPSTREAM_TRANSIENT / isUpstreamTransient）。
 */

/** 给视觉模型的默认反推话术：只要「图案描述」这一段 */
export const ASK_FOR_DETAIL = [
  '我做 POD 项目的，现在要把这张实拍图里商品的印刷图案提取出来，做成可直接印刷的平面图。',
  '请你只输出【图案本身的超详细中文描述】这一段，它会被拼进出图提示词里，因此必须满足：',
  '1) 一段话连续输出，不要分段、不要标题、不要编号、不要任何解释或前后缀；',
  '2) 覆盖：整体主题与风格、构图与各主要元素的相对位置、关键元素及其细节、画面上的文字（按原图准确拼写）、配色与色调、明暗层次；',
  '3) 只描述这张图里真实存在的内容，绝不新增原图没有的物体、文字、标志或装饰；',
  '4) 用于指导「忠实还原」：明确指出哪些元素、文字与布局必须保持原样。',
].join('\n');

export const DEFAULT_PROMPT_TEMPLATE = '生成图片：请以我提供的图片为唯一视觉参考，只提取{{SUBJECT}}表面完整的印刷图案，并将斜拍的透视画面校正为正视、平整、可直接用于 POD 商品印刷的单张平面图；按照{{SUBJECT}}本身的宽高比例保留原图构图，不按整张照片的比例裁切，不拉伸变形，不裁掉图案边缘或任何主体细节。完整保留原图主题：{{DETAIL}}忠实保留原图的配色与明暗层次，不新增物体、文字、标志或装饰，不改写文字，不改变各元素的布局。最终只输出一件商品对应的一张完整印刷平面图，不出现{{SUBJECT}}实物、房间、拍摄环境、透视角度、产品模型、展示场景、手、边框、留白、阴影、水印或多视图；图案从画布一边完整铺到另一边，四周全幅满版、无空白边、无额外边框，确保重要图案不被裁切，并呈现清晰、干净、适合印刷的高分辨率成品。';

export function buildPrompt({ template, subject = '商品', ratio = '3:2', detail = '' } = {}) {
  const body = String(template ?? DEFAULT_PROMPT_TEMPLATE)
    .replaceAll('{{SUBJECT}}', subject)
    .replaceAll('{{DETAIL}}', String(detail).trim())
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/[。．.，,；;、：:]+$/, '');
  return `${body}，${ratio}`;
}

const RATIO_TAIL = /^[\d.]+:[\d.]+$/;

export function replaceRatio(prompt, ratio) {
  const text = String(prompt ?? '');
  const at = text.lastIndexOf('，');
  if (!ratio || at < 0) return text;
  const tail = text.slice(at + 1).trim();
  if (!RATIO_TAIL.test(tail)) return text;
  return `${text.slice(0, at + 1)}${ratio}`;
}

/** 上游接口瞬时不可用（429 / 5xx / 连接中断等）重试标记 */
export const UPSTREAM_TRANSIENT = 'UPSTREAM_TRANSIENT';
const UPSTREAM_TRANSIENT_RE = /upstream_status:\s*(?:HTTP\s*)?(?:429|5\d\d)|\bHTTP\s*(?:429|5\d\d)\b|no available channel|overloaded|service unavailable|bad gateway|gateway timeout|too many requests|rate limit(?:ed)?|ECONNRESET|ETIMEDOUT|socket hang up|fetch failed|connection (?:reset|refused)/i;

export function isUpstreamTransient(message) {
  return UPSTREAM_TRANSIENT_RE.test(String(message ?? ''));
}
