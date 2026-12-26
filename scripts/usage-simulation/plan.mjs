/**
 * The plan of the simulated week (Gate v4.6 #3, FR-034, FR-035, D24): who has which notebooks and how many questions
 * are asked on which day. Everything is checked before the first request. A plan contains nothing personal.
 */
const DAY_MS = 86_400_000;
const LIMITS = ["attemptsPerDay", "minutesPerDay", "failuresInRow"];
const CHANNELS = new Set(["api", "browser"]);

/** The plan cannot be used. The message is safe to show. */
export class PlanError extends Error {}

const isCount = (value) => Number.isInteger(value) && value >= 0;
const sum = (numbers) => numbers.reduce((total, number) => total + number, 0);

/** All questions of a notebook in a fixed order: the first of each document, then the second, and so on. */
function questionsOf(notebook, documents) {
  const lists = notebook.documents.map((name) => documents[name].questions);
  const longest = Math.max(...lists.map(({ length }) => length));
  return Array.from({ length: longest }, (_, index) =>
    lists.flatMap((questions) => questions[index] ?? []),
  ).flat();
}

function checkNotebook(notebook, { days, accounts, documents }) {
  const { label, account, via, createdOn, reports, questions } = notebook;
  const reject = (problem) => {
    throw new PlanError(`Plan, notebook ${label}: ${problem}.`);
  };
  if (!accounts.includes(account)) reject("its account is not in the plan");
  const names = notebook.documents;
  if (!names?.length || names.some((name) => !documents[name])) {
    reject("a document is missing in the plan");
  }
  if (!CHANNELS.has(via)) reject('"via" must be "api" or "browser"');
  if (questions?.length !== days || !questions.every(isCount)) {
    reject(`"questions" needs one number for each of the ${days} days`);
  }
  if (!isCount(reports)) reject('"reports" must be a number');
  if (!isCount(createdOn) || createdOn < 1 || createdOn > days) {
    reject('"createdOn" must be a day of the plan');
  }
  if (sum(questions.slice(0, createdOn - 1)) > 0) {
    reject("it has questions before it is created");
  }
  if (sum(questions) > questionsOf(notebook, documents).length) {
    reject("its documents do not have enough questions");
  }
}

function checkLimits({ limits, days, notebooks }) {
  for (const name of LIMITS) {
    if (!isCount(limits?.[name]) || limits[name] === 0) {
      throw new PlanError(`The plan has no limit "${name}". A run without limits is not allowed.`);
    }
  }
  for (let day = 1; day <= days; day += 1) {
    const attempts = sum(notebooks.map(({ questions }) => questions[day - 1]));
    if (attempts > limits.attemptsPerDay) {
      throw new PlanError(
        `Plan, day ${day}: ${attempts} attempts are more than the limit of ${limits.attemptsPerDay}.`,
      );
    }
  }
}

export function loadPlan(plan) {
  const { days, startDate, accounts = [], notebooks = [] } = plan;
  if (!isCount(days) || days === 0) throw new PlanError("The plan has no number of days.");
  if (startDate !== undefined && !/^\d{4}-\d{2}-\d{2}$/.test(startDate)) {
    throw new PlanError('"startDate" must be a date such as 2027-01-11.');
  }
  if (accounts.length === 0 || !accounts.every((label) => /^[a-z]+(-[a-z0-9]+)*$/.test(label))) {
    throw new PlanError('Each account needs a neutral label such as "heavy-1".');
  }
  const labels = notebooks.map(({ label }) => label);
  const duplicate = labels.find((label, index) => labels.indexOf(label) !== index);
  if (duplicate) throw new PlanError(`The plan has two notebooks with the label ${duplicate}.`);
  for (const notebook of notebooks) checkNotebook(notebook, plan);
  checkLimits(plan);
  return plan;
}

/** The UTC date of a day, or `undefined` while the owner has not set the start. */
export function dateOfDay({ startDate }, day) {
  if (!startDate) return;
  return new Date(Date.parse(startDate) + (day - 1) * DAY_MS).toISOString().slice(0, 10);
}

/** What each account does on one day, in the order of the plan. */
export function tasksOfDay(plan, day) {
  return plan.accounts.flatMap((account) => {
    const notebooks = plan.notebooks
      .filter((notebook) => notebook.account === account)
      .filter(({ createdOn, questions }) => createdOn === day || questions[day - 1] > 0)
      .map((notebook) => {
        const asked = sum(notebook.questions.slice(0, day - 1));
        return {
          ...notebook,
          texts: notebook.documents.map((name) => ({ name, text: plan.documents[name].text })),
          questions: questionsOf(notebook, plan.documents)
            .slice(asked, asked + notebook.questions[day - 1])
            .map((text, index) => ({ key: `${notebook.label}-${asked + index + 1}`, text })),
        };
      });
    return notebooks.length > 0 ? [{ account, notebooks }] : [];
  });
}
