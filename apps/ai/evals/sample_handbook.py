"""A made-up handbook for a made-up community garden. One string for each page."""

TITLE = "Willow Lane Garden Handbook.pdf"

PAGES = [
    """Welcome to Willow Lane
Willow Lane is a community garden with 48 plots on the site of a former brickworks. It
was founded in 1997 by eleven neighbours who were tired of looking at an empty lot. Today
about 130 people garden here, from beginners to retired farmers. This handbook explains
how we share the land, the tools and the work. Please read it before your first season,
and keep it, because most questions that reach the committee are answered here.""",
    """Getting a plot
Plots are given out in the order of the waiting list. Most people wait between eight and
fourteen months. When a plot becomes free, the secretary sends an email, and you have ten
days to accept. After that, the offer goes to the next person. Each household can hold
one plot. A full plot measures 40 square metres, and a half plot 20. We recommend that
beginners start with a half plot, because weeds grow faster than enthusiasm.""",
    """Fees and payment
A full plot costs 96 euros a year, and a half plot 54 euros. Students and people who
receive benefits pay half. The amount is due on 1 March, by bank transfer only. We do not
accept cash. Whoever has not paid by 15 April loses the plot. New members also leave a
deposit of 30 euros for the gate key. You get it back when you return the key.""",
    """Opening times and the gate
Members may enter at any time between sunrise and sunset. The gate must be locked behind
you, even if you only leave for a moment, because we have had thefts. Visitors are
welcome on Sundays from 14:00 to 17:00, and at other times only together with a member.
If you lose your key, tell the caretaker at once. The locks then have to be changed.""",
    """Water
Rain is collected in four large tanks behind the tool shed. Please use them first. The
taps along the main path are switched on from April to October, and are drained in winter
so that the pipes do not burst. During a dry spell the committee can forbid the use of
hoses. Watering cans are always allowed. Water early in the morning or in the evening:
at noon, most of it evaporates before it reaches the roots.""",
    """Soil and compost
The brickworks left lead in the ground in the north-eastern corner. Plots 41 to 48
therefore have raised beds with fresh earth, and nothing may be planted outside them.
Everyone may use the three compost bays. Put in leaves, grass and raw vegetable scraps.
Cooked food, meat and bread attract rats and do not belong there. Compost needs about
nine months. The bay with the green sign is ready to be used.""",
    """What you may grow
You can grow vegetables, herbs, flowers and berries. Trees are not allowed, because their
shade falls on the neighbours. Bamboo, mint outside a pot, and Japanese knotweed are
forbidden, because they spread and are almost impossible to remove. Sunflowers and
climbing beans belong on the northern edge of a plot. At least half of every plot must be
planted by the end of May.""",
    """Pests and chemicals
Willow Lane is an organic garden. Weedkillers, slug pellets with metaldehyde and
artificial fertilisers are banned. Against slugs, collect them after dusk, or lay copper
tape around the beds. A mixture of water and a little soft soap helps against greenfly.
If you find potato blight, remove the plants on the same day, and tell your neighbours.
Diseased plants go into the grey bin, never on the compost.""",
    """Tools and machines
Spades, forks and wheelbarrows are in the shed. The code for the door is 5820, and it
changes every January. Clean what you used, and bring it back on the same day. The
shredder and the two-wheeled tractor may be used only by people who have done the safety
course, which Marta Osei gives every spring. Goggles and gloves hang next to the door,
and wearing them is compulsory.""",
    """Shared work
Every member gives twelve hours a year to the community. On the first Saturday of each
month we work together from 9:00 until noon: we cut hedges, mend paths and clean the
gutters. Afterwards there is soup. If you cannot take part, you can write the newsletter
or look after the website instead. For each missing hour we charge 10 euros at the end of
the year.""",
    """Animals, children and noise
Dogs are welcome on a lead, but not on other people's plots. Children must be with an
adult near the pond, which is one metre deep. The bees at the southern fence belong to
Tomas Lindqvist. Please keep a distance of three metres, and do not open the hives. If
you are allergic to stings, tell the people you garden with. Radios and petrol engines
are not allowed on Sundays and public holidays.""",
    """Emergencies and contacts
A first-aid kit and a fire extinguisher hang on the inside of the shed door. The nearest
defibrillator is in the library across the road. In case of fire, call 112 and open both
gates for the engines. The caretaker, Ines Baptista, can be reached at extension 317. The
committee meets on the second Tuesday of every other month, and every member may come and
listen. Whoever wants to give up a plot has to say so in writing by 30 September.""",
]

# Each question, and the page with the answer. Most use other words than the handbook.
QUESTIONS = [
    ("How long until I get my own piece of land?", 2),
    ("What do I have to pay for a small plot?", 3),
    ("Is there a discount if I am at university?", 3),
    ("Can my friends come to look around at the weekend?", 4),
    ("When is the best time of day to give plants a drink?", 5),
    ("Why are there raised beds in plots 41 to 48?", 6),
    ("Can I throw leftover pasta on the heap?", 6),
    ("Am I allowed to plant an apple tree?", 7),
    ("How do I get rid of snails without poison?", 8),
    ("5820", 9),
    ("Who teaches how to operate dangerous equipment?", 9),
    ("What happens if I skip the monthly work day?", 10),
    ("Whose beehives are those?", 11),
    ("Someone's heart has stopped, where is the device?", 12),
    ("How do I cancel my membership?", 12),
]

# Written after the search was finished. The settings in search.py were chosen with the
# questions above, so only these show how it does with something new.
NEW_QUESTIONS = [
    ("How old is the garden?", 1),
    ("How much time do I have to say yes to an offer?", 2),
    ("Can I pay with banknotes?", 3),
    ("I cannot find my key any more", 4),
    ("Why is there no water from the taps in January?", 5),
    ("Which plants are forbidden because they spread?", 7),
    ("Can I spray something to kill weeds?", 8),
    ("Do I have to wear safety glasses?", 9),
    ("May I bring my puppy?", 11),
    ("Ines Baptista", 12),
]
# Harder: about gardens, but the handbook does not say it.
NEW_WITHOUT_ANSWER = [
    "How do I prune roses?",
    "How much does a greenhouse cost?",
    "Where can I park my car?",
    "Which day is the rubbish collected?",
    "Is there free wifi?",
]

# The handbook says nothing about these.
WITHOUT_ANSWER = [
    "What is the capital of Mongolia?",
    "How do I reset my email password?",
    "Which train goes to the airport?",
    "What does the insurance pay after a car accident?",
    "How do I bake sourdough bread?",
]
