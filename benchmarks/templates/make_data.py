# Deterministic orders + customers dataset with typical mess, and the ground truth for the benchmark questions.
import numpy as np, pandas as pd, json, os, urllib.request
os.makedirs('data', exist_ok=True)
if not os.path.exists('data/titanic.csv'):
  urllib.request.urlretrieve('https://raw.githubusercontent.com/datasciencedojo/datasets/master/titanic.csv', 'data/titanic.csv')
rng = np.random.default_rng(7)
n_c = 400
countries = ['Germany', 'France', 'Netherlands', 'Spain', 'Italy']
customers = pd.DataFrame({'customer_id': [f'C{i:04d}' for i in range(1, n_c + 1)],
  'country': rng.choice(countries, n_c, p=[.3, .25, .15, .15, .15]),
  'segment': rng.choice(['Consumer', 'Business'], n_c, p=[.7, .3]),
  'signup_date': pd.to_datetime('2023-01-01') + pd.to_timedelta(rng.integers(0, 700, n_c), 'D')})
n_o = 5000
products = {'Laptop': 900, 'Monitor': 220, 'Keyboard': 45, 'Mouse': 25, 'Headset': 80, 'Dock': 150}
prod = rng.choice(list(products), n_o, p=[.12, .18, .2, .25, .15, .1])
orders = pd.DataFrame({'order_id': np.arange(100001, 100001 + n_o),
  'customer_id': rng.choice(customers.customer_id, n_o),
  'order_date': pd.to_datetime('2024-01-01') + pd.to_timedelta(rng.integers(0, 731, n_o), 'D'),
  'product': prod, 'quantity': rng.integers(1, 6, n_o)})
orders['unit_price'] = [round(products[p] * rng.uniform(.85, 1.1), 2) for p in prod]
orders['discount'] = rng.choice([0, 0, 0, .05, .1, .2], n_o)
orders['status'] = rng.choice(['delivered', 'delivered', 'delivered', 'delivered', 'returned', 'cancelled'], n_o)
orders.loc[rng.choice(n_o, 60, replace=False), 'discount'] = np.nan   # missing discounts
# Messy date strings: day-first text as an export from a spreadsheet would give.
out = orders.copy(); out['order_date'] = out.order_date.dt.strftime('%d/%m/%Y')
out.to_csv('data/orders.csv', index=False)
c = customers.copy(); c['signup_date'] = c.signup_date.dt.strftime('%Y-%m-%d'); c.to_csv('data/customers.csv', index=False)

o = orders.copy(); o['revenue'] = o.quantity * o.unit_price * (1 - o.discount.fillna(0))
d = o[o.status == 'delivered']
t = pd.read_csv('data/titanic.csv')
truth = []
def q(files, question, answer, chart=False): truth.append({'files': files, 'question': question, 'answer': answer, 'chart': chart})
q(['titanic.csv'], 'What share of passengers survived, by passenger class? Give percentages.',
  '; '.join(f'class {k}: {v:.1f}%' for k, v in (t.groupby('Pclass').Survived.mean() * 100).items()))
q(['titanic.csv'], 'What was the median age of female passengers who survived?', f"{t[(t.Sex=='female')&(t.Survived==1)].Age.median():g} years")
q(['titanic.csv'], 'Which port of embarkation had the highest average fare, and what was it?',
  (lambda s: f"{s.idxmax()} (Cherbourg), average fare {s.max():.2f}")(t.groupby('Embarked').Fare.mean()))
q(['titanic.csv'], 'How many passengers travelled alone (no siblings, spouses, parents or children aboard), and what was their survival rate?',
  (lambda a: f"{len(a)} passengers, survival rate {a.Survived.mean()*100:.1f}%")(t[(t.SibSp == 0) & (t.Parch == 0)]))
q(['titanic.csv'], 'Make a bar chart of survival rate by sex and class.', 'A chart of survival rate for each sex and class combination (female 1st ~96.8%, male 3rd ~13.5%).', chart=True)
q(['orders.csv'], 'What was the total revenue of delivered orders in 2025? Revenue is quantity × unit price × (1 − discount); treat a missing discount as no discount.',  # exact sum 875,502.615: .61 or .62
  (lambda v: f"{v:,.2f} (the exact sum ends in .xx5, so rounding either way is correct)")(d[d.order_date.dt.year == 2025].revenue.sum()))
q(['orders.csv'], 'Which product had the highest return rate (returned orders as a share of all its orders), and what was the rate?',
  (lambda s: f"{s.idxmax()}, {s.max()*100:.1f}%")(o.groupby('product').status.apply(lambda x: (x == 'returned').mean())))
q(['orders.csv', 'customers.csv'], 'Which country generated the most revenue from delivered orders by Business customers, and how much? Revenue is quantity × unit price × (1 − discount), missing discount = 0.',
  (lambda s: f"{s.idxmax()}, {s.max():,.2f}")(d.merge(customers, on='customer_id').query("segment=='Business'").groupby('country').revenue.sum()))
q(['orders.csv'], 'In which month (year and month) was the number of delivered orders highest, and how many were there?',
  (lambda s: f"{s.idxmax()}, {s.max()} orders")(d.groupby(d.order_date.dt.to_period('M')).size()))
q(['orders.csv', 'customers.csv'], 'Plot monthly revenue from delivered orders for each customer segment as a line chart (revenue = quantity × unit price × (1 − discount), missing discount = 0).',
  'A line chart with one line per segment (Consumer, Business) over the 24 months of 2024–2025.', chart=True)
json.dump(truth, open('data_questions.json', 'w'), indent=1)
for x in truth: print(x['question'][:60], '->', x['answer'])
