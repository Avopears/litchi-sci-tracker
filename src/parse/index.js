// 在 offscreen 文档里运行的解析器。输入 Document，输出能跨消息传递的纯数据。
import { aipPage } from './aip.js';
import { loginForm } from './forms.js';
import { mdpiTables } from './mdpi.js';
import { opticaPage } from './optica.js';
import { scicloudPage } from './scicloud.js';
import { springerPage } from './springer.js';

export const PARSERS = { aipPage, loginForm, mdpiTables, opticaPage, scicloudPage, springerPage };
