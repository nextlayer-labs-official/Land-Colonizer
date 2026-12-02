import { Children, isValidElement } from 'react';

// For a read-only dropdown: the text of the <option> whose value matches, so view mode shows
// "House" / "Divided" instead of the stored code. Falls back to the value itself.
export default function optionLabel(children, value) {
  if (value == null || value === '') return value;
  let found;
  const walk = (nodes) => Children.forEach(nodes, (el) => {
    if (found !== undefined || !isValidElement(el)) return;
    if (el.type === 'option' && String(el.props.value) === String(value)) found = el.props.children;
    else if (el.props?.children) walk(el.props.children);
  });
  walk(children);
  return found !== undefined ? found : value;
}
