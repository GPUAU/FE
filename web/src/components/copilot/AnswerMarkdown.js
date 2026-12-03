import { defineComponent, h } from 'vue';
import { safeUrl } from '../../lib/query-agent.js';

function bold(text) {
  return text.split(/(\*\*.+?\*\*)/g).map(part =>
    part.startsWith('**') && part.endsWith('**') && part.length > 4 ? h('strong', part.slice(2, -2)) : part);
}

function inline(text) {
  const children = [];
  let offset = 0;
  for (const match of text.matchAll(/\[([^\]]+)\]\(([^)\s]+)\)/g)) {
    children.push(...bold(text.slice(offset, match.index)));
    const href = safeUrl(match[2]);
    const label = bold(match[1]);
    children.push(...(href ? [h('a', { href, target: '_blank', rel: 'noopener noreferrer' }, label)] : label));
    offset = match.index + match[0].length;
  }
  return children.concat(bold(text.slice(offset)));
}

function tableRow(line, tag) {
  return h('tr', line.trim().replace(/^\||\|$/g, '').split('|').map(cell => h(tag, inline(cell.trim()))));
}

export default defineComponent({
  name: 'AnswerMarkdown',
  props: { text: { type: String, default: '' } },
  setup(props) {
    return () => {
      const blocks = [], lines = props.text.split('\n');
      for (let i = 0; i < lines.length;) {
        const line = lines[i++];
        if (!line.trim()) continue;
        if (!/^\s*\|/.test(line)) {
          blocks.push(h('p', /^\s*[-•·]\s/.test(line) ? { class: 'bul' } : {}, inline(line)));
          continue;
        }
        if (i < lines.length && /^\s*\|[\s|:-]*$/.test(lines[i])) i++;
        const rows = [];
        while (i < lines.length && /^\s*\|/.test(lines[i])) rows.push(tableRow(lines[i++], 'td'));
        blocks.push(h('div', { class: 'tw' }, [h('table', [
          h('thead', [tableRow(line, 'th')]), h('tbody', rows),
        ])]));
      }
      return blocks;
    };
  },
});
