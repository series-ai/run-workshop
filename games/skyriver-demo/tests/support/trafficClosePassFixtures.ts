import type { ShaderMaterial } from 'three';

export type ClosePassVector = readonly [number, number, number];
export interface CapturedClosePass {
  readonly name: string;
  readonly profileIndex: number;
  readonly physicalScale: number;
  readonly appearanceSeed: number;
  readonly cameraForward: ClosePassVector;
  readonly frames: readonly {
    readonly time: number;
    readonly position: ClosePassVector;
    readonly direction: ClosePassVector;
    readonly camera: ClosePassVector;
    readonly physicalLampWorld: readonly ClosePassVector[];
    readonly physicalCenterClip: readonly (readonly number[])[];
  }[];
}

// These are actual Float32 poses and cameras from the west, corner-sw, and maxY failures.
// They stay fixed when route IDs, assignment order, or source speeds change.
export const CAPTURED_CLOSE_PASSES: readonly CapturedClosePass[] = [
  {
    "name": "west-court-interceptor",
    "profileIndex": 1,
    "physicalScale": 2.044692039489746,
    "appearanceSeed": 0.8683974146842957,
    "cameraForward": [
      -0.7790598895573573,
      0.573576436351366,
      0.2531319026621215
    ],
    "frames": [
      {
        "time": 17.500000000000373,
        "position": [
          -4700.3974609375,
          3002.08349609375,
          -2956.3916015625
        ],
        "direction": [
          0.4620615635634125,
          -0.11317503882821016,
          -0.8795967951644478
        ],
        "camera": [
          -4686.50422624039,
          2991.854716312156,
          -2960.905787159977
        ],
        "physicalLampWorld": [
          [
            -4697.424414858109,
            3001.478767958344,
            -2962.05119761966
          ],
          [
            -4703.205590856116,
            3002.730147053067,
            -2951.0459457633656
          ]
        ],
        "physicalCenterClip": [
          [
            4.178887773978579,
            3.544212006061724,
            13.537865081211027,
            13.73767025595862
          ],
          [
            -3.947083049267481,
            -3.2447285303469444,
            21.54540371165708,
            21.745094493812758
          ]
        ]
      },
      {
        "time": 17.51666666666704,
        "position": [
          -4699.31640625,
          3001.8154296875,
          -2958.40869140625
        ],
        "direction": [
          0.4762639665571391,
          -0.1195535917266774,
          -0.8711369426585647
        ],
        "camera": [
          -4682.047245364808,
          2989.101152015052,
          -2964.019781915264
        ],
        "physicalLampWorld": [
          [
            -4696.251597152605,
            3001.169657436459,
            -2964.0145499519563
          ],
          [
            -4702.2109765572095,
            3002.5008464711796,
            -2953.114217532946
          ]
        ],
        "physicalCenterClip": [
          [
            4.104497218637529,
            3.5557138217210134,
            17.78983101074913,
            17.98957544356017
          ],
          [
            -3.876507605387003,
            -3.2552579372033086,
            25.955421669509626,
            26.15504945185876
          ]
        ]
      },
      {
        "time": 17.533333333333708,
        "position": [
          -4698.19970703125,
          3001.53173828125,
          -2960.411865234375
        ],
        "direction": [
          0.4902996761309984,
          -0.12587798006532452,
          -0.8624157707976542
        ],
        "camera": [
          -4677.554619957975,
          2986.331962717947,
          -2967.1198606549256
        ],
        "physicalLampWorld": [
          [
            -4695.04418747894,
            3000.8452654120065,
            -2965.9622866591803
          ],
          [
            -4701.179711330088,
            3002.2555933812805,
            -2955.170167494244
          ]
        ],
        "physicalCenterClip": [
          [
            4.028897930102029,
            3.566226976502036,
            22.04324421805172,
            22.24292788825096
          ],
          [
            -3.8048039165233045,
            -3.264849889736094,
            30.36406416858993,
            30.563628970781792
          ]
        ]
      }
    ]
  },
  {
    "name": "corner-sw-sweep-bus-1",
    "profileIndex": 4,
    "physicalScale": 1.5,
    "appearanceSeed": 0.536325991153717,
    "cameraForward": [
      0.9510565162950888,
      0,
      0.3090169943751473
    ],
    "frames": [
      {
        "time": 37.583333333332575,
        "position": [
          -7080.9765625,
          3290.13916015625,
          -6627.73486328125
        ],
        "direction": [
          -0.4733713758717618,
          -0.014878694874880785,
          -0.880737284860869
        ],
        "camera": [
          -7106.179560181821,
          3290.13916015625,
          -6635.9238136321865
        ],
        "physicalLampWorld": [
          [
            -7083.8988278352945,
            3289.5972596341817,
            -6633.17192214927
          ],
          [
            -7078.0542971647055,
            3290.6810606783183,
            -6622.29780441323
          ]
        ],
        "physicalCenterClip": [
          [
            -3.9954446506340178,
            -0.9018739203533349,
            21.840930360510697,
            22.04061692088726
          ],
          [
            3.9954446506255037,
            0.9018739203533349,
            30.75982393058956,
            30.95938307911092
          ]
        ]
      },
      {
        "time": 37.59999999999924,
        "position": [
          -7081.97314453125,
          3290.110107421875,
          -6629.60400390625
        ],
        "direction": [
          -0.4676676545146206,
          -0.012600807969757398,
          -0.8838145645774926
        ],
        "camera": [
          -7103.054897309126,
          3290.110107421875,
          -6636.453880614895
        ],
        "physicalLampWorld": [
          [
            -7084.860678579956,
            3289.5822701556217,
            -6635.060965967499
          ],
          [
            -7079.085610482544,
            3290.6379446881283,
            -6624.147041845001
          ]
        ],
        "physicalCenterClip": [
          [
            -4.023212589468359,
            -0.878468732245355,
            17.534416497471028,
            17.73416457903477
          ],
          [
            4.0232125894598445,
            0.878468732245355,
            26.39954731655682,
            26.59916875429917
          ]
        ]
      },
      {
        "time": 37.61666666666591,
        "position": [
          -7082.9580078125,
          3290.0859375,
          -6631.47998046875
        ],
        "direction": [
          -0.46195583759905257,
          -0.010324645437281113,
          -0.8868428303847037
        ],
        "camera": [
          -7099.9185156864305,
          3290.0859375,
          -6636.990783535103
        ],
        "physicalLampWorld": [
          [
            -7085.810748485854,
            3289.572155176455,
            -6636.956548588897
          ],
          [
            -7080.105267139146,
            3290.599719823545,
            -6626.003412348603
          ]
        ],
        "physicalCenterClip": [
          [
            -4.0507339397563324,
            -0.8550773794710782,
            13.228053506065256,
            13.42786310666088
          ],
          [
            4.050733939750372,
            0.8550773794695645,
            22.039119830884726,
            22.238803560003362
          ]
        ]
      }
    ]
  },
  {
    "name": "corner-sw-sweep-bus-2",
    "profileIndex": 4,
    "physicalScale": 1.5,
    "appearanceSeed": 0.536325991153717,
    "cameraForward": [
      0,
      0.573576436351268,
      0.8191520442888367
    ],
    "frames": [
      {
        "time": 37.49999999999924,
        "position": [
          -7075.81201171875,
          3290.357177734375,
          -6618.490234375
        ],
        "direction": [
          -0.5017606673208574,
          -0.02628392900416375,
          -0.864607071336935
        ],
        "camera": [
          -7075.81201171875,
          3280.4629842073196,
          -6632.620607138985
        ],
        "physicalLampWorld": [
          [
            -7078.906955882958,
            3289.7448985200926,
            -6623.823276169716
          ],
          [
            -7072.717067554542,
            3290.9694569486574,
            -6613.157192580284
          ]
        ],
        "physicalCenterClip": [
          [
            2.897354290224418,
            4.256157345783003,
            12.330416557910354,
            12.530238981799357
          ],
          [
            -2.897354290226121,
            -4.256157345798139,
            21.77007344558785,
            21.969761018198824
          ]
        ]
      },
      {
        "time": 37.516666666665905,
        "position": [
          -7076.86865234375,
          3290.303955078125,
          -6620.32568359375
        ],
        "direction": [
          -0.496100852831287,
          -0.02400173198529797,
          -0.867933096892713
        ],
        "camera": [
          -7076.86865234375,
          3277.8286675874897,
          -6638.142240557036
        ],
        "physicalLampWorld": [
          [
            -7079.929195794306,
            3289.7057540118353,
            -6625.680133077269
          ],
          [
            -7073.808108893194,
            3290.9021561444147,
            -6614.971234110231
          ]
        ],
        "physicalCenterClip": [
          [
            2.8651498141497616,
            4.295785653591278,
            16.8210194508328,
            17.020777723710125
          ],
          [
            -2.8651498141531673,
            -4.295785653610956,
            26.27959912501326,
            26.479222276288965
          ]
        ]
      },
      {
        "time": 37.53333333333257,
        "position": [
          -7077.91357421875,
          3290.255615234375,
          -6622.16748046875
        ],
        "direction": [
          -0.49043177449229375,
          -0.021719822789772577,
          -0.8712088864711612
        ],
        "camera": [
          -7077.91357421875,
          3275.19923378016,
          -6643.670221631336
        ],
        "physicalLampWorld": [
          [
            -7080.939648013003,
            3289.6714928859633,
            -6627.54303425174
          ],
          [
            -7074.887500424497,
            3290.8397375827867,
            -6616.79192668576
          ]
        ],
        "physicalCenterClip": [
          [
            2.8328807969157372,
            4.335125125448667,
            21.31187119617332,
            21.51156531448396
          ],
          [
            -2.832880796919143,
            -4.3351251254713725,
            30.788875952020593,
            30.98843468551604
          ]
        ]
      }
    ]
  },
  {
    "name": "boundary-maxY-wide-interceptor",
    "profileIndex": 1,
    "physicalScale": 2.2913942337036133,
    "appearanceSeed": 0.03325125575065613,
    "cameraForward": [
      0,
      0.5735764363508559,
      0.8191520442891251
    ],
    "frames": [
      {
        "time": 65.49999999999764,
        "position": [
          2204.61572265625,
          6991.89111328125,
          -1296.926513671875
        ],
        "direction": [
          -0.07143189493513406,
          0.09576689738514765,
          -0.9928374417552949
        ],
        "camera": [
          2204.61572265625,
          6981.996919754194,
          -1311.0568864358602
        ],
        "physicalLampWorld": [
          [
            2204.1027165936594,
            6992.717005740912,
            -1304.0568246800033
          ],
          [
            2205.1015332462953,
            6991.1937600733945,
            -1290.1741946435727
          ]
        ],
        "physicalCenterClip": [
          [
            0.48025432366371074,
            7.932471731178266,
            11.68307194349374,
            11.882903615096893
          ],
          [
            -0.454795085993035,
            -7.396406504977503,
            22.181508872882738,
            22.381190567886733
          ]
        ]
      },
      {
        "time": 65.5166666666643,
        "position": [
          2204.422607421875,
          6992.1630859375,
          -1299.72509765625
        ],
        "direction": [
          -0.06561545734590715,
          0.09730050096204473,
          -0.9930897362624501
        ],
        "camera": [
          2204.422607421875,
          6979.687798446865,
          -1317.5416546195356
        ],
        "physicalLampWorld": [
          [
            2203.951387594489,
            6992.999992191798,
            -1306.8570082308163
          ],
          [
            2204.8688555580325,
            6991.455302697576,
            -1292.971133548251
          ]
        ],
        "physicalCenterClip": [
          [
            0.44113583834776093,
            7.949013747239174,
            16.188143266155897,
            16.387910580056996
          ],
          [
            -0.41775840958684046,
            -7.412196125297438,
            26.676938242615762,
            26.876555717658903
          ]
        ]
      },
      {
        "time": 65.53333333333097,
        "position": [
          2204.245849609375,
          6992.43994140625,
          -1302.5257568359375
        ],
        "direction": [
          -0.0598187080697773,
          0.09880838338430004,
          -0.9933069140692838
        ],
        "camera": [
          2204.245849609375,
          6977.383559952035,
          -1324.0284979985236
        ],
        "physicalLampWorld": [
          [
            2203.816271932741,
            6993.287676415218,
            -1309.659018153324
          ],
          [
            2204.6526700884538,
            6991.721903170332,
            -1295.7703853527812
          ]
        ],
        "physicalCenterClip": [
          [
            0.40215223873035294,
            7.965065973783081,
            20.693312280024532,
            20.893015234828
          ],
          [
            -0.38084792418564317,
            -7.4275202085676195,
            31.172273291408562,
            31.371826547838282
          ]
        ]
      }
    ]
  }
];

function installedFunction(source: string, name: string): string {
  const at = source.indexOf(`float ${name}(`), start = source.indexOf('{', at);
  if (at < 0 || start < 0) throw Error(`CLOSE-PASS-MATERIAL: missing ${name}`);
  let depth = 1;
  for (let i = start + 1; i < source.length; i += 1) {
    if (source[i] === '{') depth += 1;
    if (source[i] === '}' && --depth === 0) return source.slice(start + 1, i);
  }
  throw Error('CLOSE-PASS-MATERIAL: unclosed function');
}

export function closePassMaterial(material: ShaderMaterial): {
  facing(position: ClosePassVector, lamp: ClosePassVector, direction: ClosePassVector, camera: ClosePassVector): number;
  intensity(seed: number, lampGain: number, facing: number, head: boolean): number;
} {
  const source = material.vertexShader, main = source.slice(source.lastIndexOf('void main()'));
  const facing = main.match(/float\s+facing\s*=\s*dot\(\s*dir\s*,\s*(\w+)\s*\/\s*max\(\s*length\(\s*\1\s*\),\s*([\d.]+)\s*\)\s*\)\s*;/);
  if (!facing) throw Error('CLOSE-PASS-MATERIAL: actual facing equation is absent');
  const vector = facing[1]!, floor = Number(facing[2]);
  const origin = main.match(new RegExp(`vec3\\s+${vector}\\s*=\\s*cameraPosition\\s*-\\s*(lamp|pos)\\s*;`))?.[1];
  if (!origin || !Number.isFinite(floor)) throw Error('CLOSE-PASS-MATERIAL: unsupported actual facing origin');
  const smoothstep = (a: number, b: number, x: number): number => { const u = Math.max(0, Math.min(1, (x - a) / (b - a))); return u * u * (3 - 2 * u); };
  const gain = new Function('facing', 'head', 'smoothstep', installedFunction(source, 'trafficLampFacingGain')) as
    (facing: number, head: boolean, smooth: typeof smoothstep) => number;
  const expression = main.split('float localID =')[1]?.match(/vIntensity\s*=\s*([^;]+);/)?.[1];
  if (!expression) throw Error('CLOSE-PASS-MATERIAL: actual independent intensity equation is absent');
  const intensity = new Function('seed', 'lampGain', 'facing', 'head', 'tierPresence', 'farBrightness', 'fract', 'trafficLampFacingGain', `return (${expression});`) as
    (seed: number, lampGain: number, facing: number, head: boolean, tier: number, far: number, fract: (x: number) => number, gain: (facing: number, head: boolean) => number) => number;
  return {
    facing(position, lamp, direction, camera) {
      const at = origin === 'pos' ? position : lamp;
      const delta = camera.map((value, k) => value - at[k]!) as [number, number, number];
      const length = Math.max(Math.hypot(...delta), floor);
      return delta.reduce((sum, value, k) => sum + value * direction[k]! / length, 0);
    },
    intensity(seed, lampGain, facing, head) {
      return intensity(seed, lampGain, facing, head, 1, 1, x => x - Math.floor(x), (f, h) => gain(f, h, smoothstep));
    },
  };
}
