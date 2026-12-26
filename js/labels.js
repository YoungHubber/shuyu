// labels.js — the sixteen domains and the purposes of sentence patterns.
export const DOMAINS = [
  { key: 'logic', zh: '逻辑与证明', en: 'Logic and proof', about: '量词、条件和推理怎么说，是其他领域的骨架。' },
  { key: 'linalg', zh: '线性代数', en: 'Linear algebra', about: '矩阵的结构、分解和范数。' },
  { key: 'matcalc', zh: '矩阵微积分', en: 'Matrix calculus and autodiff', about: '梯度、雅可比和自动微分的准确说法。' },
  { key: 'analysis', zh: '分析与泛函', en: 'Real and functional analysis', about: '收敛、连续、紧性，以及函数空间。' },
  { key: 'prob', zh: '概率与测度', en: 'Probability and measure', about: '测度论概率、条件期望和各种收敛。' },
  { key: 'stats', zh: '统计推断', en: 'Statistical inference', about: '估计、检验、贝叶斯推断和它们的假设。' },
  { key: 'hdp', zh: '高维概率', en: 'High-dimensional probability', about: '尾界、覆盖数、经验过程和随机矩阵。' },
  { key: 'info', zh: '信息论', en: 'Information theory', about: '熵、散度，以及连接它们的不等式。' },
  { key: 'opt', zh: '优化', en: 'Optimization', about: '凸性、对偶、算法和收敛速率。' },
  { key: 'learn', zh: '学习理论', en: 'Learning theory', about: '泛化、复杂度、核方法和过参数化。' },
  { key: 'sde', zh: '随机过程与扩散', en: 'Stochastic processes and diffusion', about: '马尔可夫链、随机微分方程和扩散模型。' },
  { key: 'geom', zh: '几何与传输', en: 'Geometry and optimal transport', about: '流形、测地线和 Wasserstein 几何。' },
  { key: 'alg', zh: '代数与对称', en: 'Algebra and symmetry', about: '群、表示、张量和等变性。' },
  { key: 'num', zh: '数值计算', en: 'Numerical computation', about: '条件数、稳定性、分解和迭代法。' },
  { key: 'graph', zh: '图与复杂度', en: 'Graphs, combinatorics and complexity', about: '图、组合、渐近记号和计算复杂度。' },
  { key: 'rl', zh: '决策与博弈', en: 'Decisions, games and RL', about: '马尔可夫决策过程、遗憾、均衡和最优控制。' },
];
export const FUNCTIONS = {
  setup: '设定与记号', assume: '提出假设', define: '下定义', state: '陈述结论', prove: '推进证明', bound: '放缩估计', quantify: '量词与条件', cases: '分类与反证', link: '衔接与转折',
  intuit: '讲直觉', compare: '和已有工作比较', hedge: '留有余地', refer: '引用与过渡', conclude: '收尾', plot: '描述图表', talk: '讲台与白板', idiom: '白板行话', ask: '台下提问', qa: '回答提问', review: '写审稿意见', rebut: '回复审稿人',
};
